import hostWorkDetail from './testdata/hostWorkCompletedDetail.json';
import boundedPreview from './testdata/boundedWhitespaceCurrentView.json';
import { describe, expect, it, vi } from 'vitest';
import { createRuntimeThreadRecord } from './runtimeThreadRecord';
import { FlowerLiveSyncError } from './flowerLiveWire';
import { applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import type { FlowerRuntimeCurrentView, FlowerRuntimeUpdate, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';

function fixture() {
  const current: FlowerRuntimeCurrentView = { thread_id: 'thread', view_version: 1, activity: 'active', turn_id: 'turn', run_id: 'run',
    run_progress: { phase: 'streaming' }, interactions: [], queue: [], turns: [],
    items: [{ id: 'one', kind: 'assistant', ordinal: 1, turn_id: 'turn', run_id: 'run', text: '中文🌸', live: true }] };
  const base = { thread_id: 'thread', title: '', title_status: 'unset', title_generation: 0, created_at_ms: 1, updated_at_ms: 1,
    model_id: 'model', working_dir: '/', settings_revision: 0, status: 'running', source_label: '', target_labels: [], messages: [],
    read_status: { is_unread: false, snapshot: { activity_revision: 1 }, read_state: { last_seen_activity_revision: 1 } } } satisfies FlowerThreadSnapshot;
  const initial = applyFlowerRuntimeCurrentView(base, current);
  return { current, initial, record: createRuntimeThreadRecord(current, initial) };
}
function append(base = 1, text = '!', offset = 10): FlowerRuntimeUpdate {
  return { thread_id: 'thread', turn_id: 'turn', run_id: 'run', base_version: base, view_version: base + 1,
    facts: { activity: 'active', attention: {}, queue_count: 0, run_progress: { phase: 'streaming' } },
    items: [{ kind: 'append', item_id: 'one', append: { offset_bytes: offset, text } }] };
}

describe('runtime item records', () => {
  it('extends only the selected control collection at its published cursor', () => {
    const { current, initial } = fixture();
    const cursor = { thread_id: 'thread', set: 'queued' as const, generation: 2, revision: 11, position: 3, scope: 'reader' };
    const window = { has_before: false, has_after: false, reading_generation: 2, queued_count: 5, control_continuations: { queued: cursor } };
    const input = (id: string) => ({ id, request_key: id, input: { text: id } });
    const baseline = { ...current, window, queue: ['one','two','three','four'].map(input) };
    const record = createRuntimeThreadRecord(baseline, applyFlowerRuntimeCurrentView(initial, baseline));
    const page = { ...cursor, queue: [input('five')] };
    expect(record.acceptControls({ ...cursor, revision: 10 }, page)).toBe(false);
    expect(record.acceptControls(cursor, page)).toBe(true);
    expect(record.presentation[0].queued_turn_count).toBe(5);
    expect(record.presentation[0].queued_turns?.map(turn => turn.queue_id)).toEqual(['one','two','three','four','five']);
    expect(record.acceptControls(cursor, page)).toBe(false);
  });
  it('keeps validated turn references untouched when unrelated rows arrive or change', () => {
    const { current, initial } = fixture();
    let reads = 0;
    const replies = Array.from({ length: 600 }, (_, index) => ({ ...current.items![0], id: 'reply-' + index, ordinal: index,
      live: false, get text() { reads++; return 'Committed reply'; } }));
    const turn = { turn_id: 'turn', run_id: 'run', started_at: '2026-11-01T00:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      final_boundary_complete: false, final_item_ids: [], intermediate_item_ids: replies.map(item => item.id) };
    const baseline = { ...current, turns: [turn], items: replies };
    const record = createRuntimeThreadRecord(baseline, applyFlowerRuntimeCurrentView(initial, baseline));
    const thread = record.initializeThread();
    const next = { ...current.items![0], id: 'thinking', kind: 'thinking' as const, ordinal: replies.length };
    reads = 0;
    record.apply(thread, { ...append(), items: [{ kind: 'add', item_id: next.id, item: next }] });
    record.apply(thread, { ...append(2), items: [{ kind: 'replace', item_id: next.id, item: { ...next, live: false } }] });
    expect(reads).toBe(0);
    expect(() => record.apply(thread, { ...append(3), items: [{ kind: 'remove', item_id: replies[0].id }] })).toThrow('invalid canonical turn');
  });

  it('validates a live replacement without rebuilding the retained item index', () => {
    const { current, initial } = fixture();
    let reads = 0;
    const retained = { ...current.items![0], ordinal: 0, get id() { reads++; return 'retained'; } };
    const baseline = { ...current, items: [retained, ...current.items!] };
    const record = createRuntimeThreadRecord(baseline, applyFlowerRuntimeCurrentView(initial, baseline));
    const thread = record.initializeThread();
    reads = 0;
    record.apply(thread, { ...append(), items: [{ kind: 'replace', item_id: 'one', item: { ...current.items![0], text: 'Replacement' } }] });
    expect(record.item('one')?.text).toBe('Replacement');
    expect(reads).toBe(0);
  });

  it('appends ordered live rows without reading every older ordinal, and honors explicit reordering', () => {
    const { current, initial } = fixture();
    let reads = 0;
    const history = Array.from({ length: 600 }, (_, index) => ({ ...current.items![0], id: `old-${index}`, live: false,
      get ordinal() { reads++; return index; } }));
    const view = { ...current, items: history };
    const record = createRuntimeThreadRecord(view, applyFlowerRuntimeCurrentView(initial, view));
    const thread = record.initializeThread();
    const add = (ordinal: number) => ({ kind: 'add' as const, item_id: `new-${ordinal}`, item: { ...current.items![0], id: `new-${ordinal}`, ordinal } });
    reads = 0;
    record.apply(thread, { ...append(), items: [add(610), add(615)] });
    expect(reads).toBeLessThan(5);
    const ids = thread.messages.map(message => message.id);
    expect(ids).toEqual([...history.map(item => item.id), 'new-610', 'new-615']);
    const reversed = [...ids].reverse();
    record.apply(thread, { ...append(2), items: [], item_order: { value: reversed } });
    expect(thread.messages.map(message => message.id)).toEqual(reversed);
    record.apply(thread, { ...append(3), items: [add(605)] });
    expect(thread.messages.map(message => message.id)).toEqual([...history.map(item => item.id), 'new-605', 'new-610', 'new-615']);
  });

  it('refreshes and clears the matching running tool argument preview', () => {
    const { current, initial } = fixture();
    const tool = { id: 'tool', kind: 'tool' as const, ordinal: 2, turn_id: 'turn', run_id: 'run',
      activity: { item_id: 'tool', tool_id: 'call', tool_name: 'write', kind: 'tool', status: 'running', severity: 'normal' } };
    const view = { ...current, items: [...current.items!, tool] };
    const record = createRuntimeThreadRecord(view, applyFlowerRuntimeCurrentView(initial, view));
    const call = { thread_id: 'thread', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
      attempt_id: 'attempt', attempt_epoch: 1, call_id: 'call', name: 'write', arguments_complete: false, preview: { additions: 2 } };
    const update = { ...append(), items: [], tool_call_previews: { value: [call] } };
    record.apply(record.initializeThread(), update);
    expect(record.initializeThread().messages.at(-1)?.blocks?.[0]).toMatchObject({ type: 'activity-timeline', items: [{ argument_preview: { additions: 2 } }] });
    record.apply(record.initializeThread(), { ...update, base_version: 2, view_version: 3, tool_call_previews: { value: [] } });
    const block = record.initializeThread().messages.at(-1)?.blocks?.[0];
    expect(block?.type).toBe('activity-timeline');
    if (block?.type === 'activity-timeline') expect(block.items[0].argument_preview).toBeUndefined();
    expect(record.initializeThread().messages).toHaveLength(2);
  });

  it('accepts canonical pages without replacing live facts or scanning archives on text append', () => {
    const { initial, record } = fixture();
    const anchor = record.item('one')!;
    const archived = { id: 'old', kind: 'user' as const, ordinal: 0, canonical_ordinal: 1, text: 'history', turn_id: 'prior', run_id: 'prior' };
    expect(record.acceptPage({ thread_id: 'thread', leaf_id: 'leaf', items: [archived], first_item_id: 'old', last_item_id: 'old', has_before: false, has_after: true }, anchor)).toBe(true);
    const live = record.initializeThread().messages.at(-1);
    expect(record.version).toBe(1);
    expect(record.initializeThread().status).toBe('running');
    expect(record.initializeThread().messages.map(value => value.id)).toEqual(['old', 'one']);
    let reads = 0;
    Object.defineProperty(archived, 'ordinal', { get() { reads++; return 0; } });
    record.apply(initial, append());
    expect(reads).toBe(0);
    expect(record.initializeThread().messages.at(-1)).toBe(live);
    expect(record.initializeThread().messages.at(-1)?.content).toBe('中文🌸!');
    expect(record.acceptPage({ thread_id: 'thread', leaf_id: 'leaf', items: [], has_before: false, has_after: false }, anchor)).toBe(false);
  });

  it('rejects an unobserved running tool without installing stale page facts', () => {
    const { record } = fixture();
    const item = { id: 'pending', kind: 'tool' as const, ordinal: 0, canonical_ordinal: 1, activity: { status: 'running' } };
    expect(() => record.acceptPage({ thread_id: 'thread', leaf_id: 'leaf', items: [item], first_item_id: item.id, last_item_id: item.id, has_before: false, has_after: true }, record.item('one')!)).toThrow('unobserved mutable history item');
    expect(record.item('pending')).toBeUndefined();
    expect(record.version).toBe(1);
  });
  it('validates growing preview counters and removes a withdrawn preview without changing history', () => {
    const { current, initial } = fixture();
    const call = { thread_id: 'thread', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
      attempt_id: 'attempt', attempt_epoch: 1, call_id: 'new', name: 'inspect', arguments_complete: false, preview: { additions: 1 } };
    const baseline = { ...current, tool_call_previews: [call] };
    const record = createRuntimeThreadRecord(baseline, applyFlowerRuntimeCurrentView(initial, baseline));
    const change = { ...append(), items: [], tool_call_previews: { value: [{ ...call, preview: { additions: -1 } }] } };
    expect(() => record.apply(record.initializeThread(), change)).toThrow('invalid tool argument preview line count');
    expect(record.initializeThread().messages.at(-1)?.blocks?.[0]).toMatchObject({ call: { preview: { additions: 1 } } });
    record.apply(record.initializeThread(), { ...change, tool_call_previews: { value: [{ ...call, preview: null }] } });
    expect(record.initializeThread().messages.map(message => message.id)).toEqual(['one']);
  });

  it('updates argument counters without visiting completed tools or replacing timeline membership', () => {
    const { current, initial } = fixture();
    let toolReads = 0;
    const activity = { item_id: 'done', tool_id: 'done', kind: 'tool', status: 'success',
      tool_name: 'inspect', severity: 'quiet', presentation: { renderer: 'structured', payload: {} } };
    const call = { thread_id: 'thread', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
      attempt_id: 'attempt', attempt_epoch: 1, call_id: 'new', name: 'inspect', arguments_complete: false, preview: { additions: 1 } };
    const baseline = { ...current, items: [...Array.from({ length: 100 }, (_, index) => ({
      id: 'done-' + index, turn_id: 'turn', run_id: 'run', ordinal: index, kind: 'tool' as const,
      get activity() { toolReads++; return { ...activity, item_id: 'done-' + index, tool_id: 'done-' + index }; },
    })), { ...current.items![0], ordinal: 100 }], tool_call_previews: [call] };
    const record = createRuntimeThreadRecord(baseline, applyFlowerRuntimeCurrentView(initial, baseline));
    const messages = record.initializeThread().messages;
    const preview = messages.at(-1)!;
    toolReads = 0;
    const update = { ...append(), tool_call_previews: { value: [{ ...call, preview: { additions: 2 } }] } };
    record.apply(record.initializeThread(), update);
    expect(toolReads).toBe(0);
    expect(record.initializeThread().messages).toBe(messages);
    expect(record.initializeThread().messages.at(-1)).toBe(preview);
    expect(preview.blocks?.[0]).toMatchObject({ type: 'tool-call-preview', call: { preview: { additions: 2 } } });
  });

  it.each([100, 10000])('does not revisit %i archived items for a text append', count => {
    const { current, initial } = fixture();
    let historicalReads = 0;
    const history = Array.from({ length: count }, (_, index) => ({ ...current.items![0],
      id: 'history-' + index, live: false, text: 'Stable history',
      get ordinal() { historicalReads++; return index + 1; },
    }));
    const window = { leaf_id: 'leaf', first_item_id: history[0].id, last_item_id: history.at(-1)!.id, has_before: false, has_after: true };
    const old = { ...current, items: history, window };
    const previous = createRuntimeThreadRecord(old, applyFlowerRuntimeCurrentView(initial, old));
    const tail = { ...current, items: [{ ...current.items![0], ordinal: count + 1 }],
      window: { ...window, first_item_id: 'one', last_item_id: 'one', has_before: true, has_after: false } };
    const record = createRuntimeThreadRecord(tail, applyFlowerRuntimeCurrentView(initial, tail), previous);
    const before = record.initializeThread();
    const messages = before.messages, turns = before.turns, bounds = before.history_window;
    historicalReads = 0;
    for (let i = 0; i < 20; i++) record.apply(record.initializeThread(), append(i + 1, '!', 10 + i));
    expect(historicalReads).toBe(0);
    expect(before.messages).toBe(messages);
    expect(before.turns).toBe(turns);
    expect(before.history_window).toBe(bounds);
    expect(before.messages.at(-1)!.content).toBe('中文🌸' + '!'.repeat(20));
  });

  it('retains canonical timing from a first sealed baseline across cold loads and hydration', () => {
    const { current, initial } = fixture();
    const start = '2026-10-23T12:00:00.123456Z';
    const end = '2026-10-23T12:00:03.623456Z';
    const item = { ...current.items![0], kind: 'thinking' as const, live: false, output_started_at: start, output_ended_at: end,
      created_at: '2026-10-23T12:01:00Z', text: '中文', body: { field: 'reasoning', source_id: 'one', bytes: 10, preview_bytes: 6 } };
    const sealed = { ...current, items: [item] };
    const expected = { started_at_ms: Date.parse(start), ended_at_ms: Date.parse(end), source: 'runtime' };
    const cold = applyFlowerRuntimeCurrentView(initial, sealed);
    expect(cold.messages[0].thinking_timing).toEqual(expected);
    const record = createRuntimeThreadRecord(sealed, cold);
    expect(record.hydrate(item, { ...item, body: undefined, text: '中文🌸' })).toBe(true);
    expect(record.initializeThread().messages[0].thinking_timing).toEqual(expected);
    const observed = { ...initial, messages: [{ ...cold.messages[0], thinking_timing: { started_at_ms: Date.parse(start) - 1000, ended_at_ms: Date.parse(end) + 60000 } }] };
    expect(applyFlowerRuntimeCurrentView(observed, sealed).messages[0].thinking_timing).toEqual(expected);
    const zero = { ...sealed, items: [{ ...item, output_ended_at: start }] };
    expect(applyFlowerRuntimeCurrentView(initial, zero).messages[0].thinking_timing).toEqual({ started_at_ms: Date.parse(start), ended_at_ms: Date.parse(start), source: 'runtime' });
    const resumed = { ...sealed, items: [{ ...item, live: true, output_ended_at: undefined }] };
    expect(applyFlowerRuntimeCurrentView(cold, resumed).messages[0].thinking_timing).toEqual({ started_at_ms: Date.parse(start), source: 'runtime' });
  });

  it('rejects incomplete or reversed canonical output timing', () => {
    const { current, initial } = fixture();
    for (const timing of [
      { output_started_at: 'bad', output_ended_at: 'bad' },
      { output_started_at: '2026-10-23T12:00:02Z', output_ended_at: '2026-10-23T12:00:01Z' },
      { output_started_at: '2026-10-23T12:00:01Z' },
      { output_ended_at: '2026-10-23T12:00:01Z' },
    ]) {
      expect(() => applyFlowerRuntimeCurrentView(initial, { ...current, items: [{ ...current.items![0], kind: 'thinking', live: false, ...timing }] })).toThrow('invalid output timing');
    }
  });

  it('freezes observed thinking across replacement, hydration and reconnect without inventing historical timing', () => {
    const started = Date.parse('2026-10-23T12:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(started + 4000);
      const { current, initial } = fixture();
      const thinking = { ...current.items![0], kind: 'thinking' as const, created_at: new Date(started).toISOString() };
      const live = { ...current, items: [thinking] };
      const projected = applyFlowerRuntimeCurrentView(initial, live);
      const record = createRuntimeThreadRecord(live, projected);
      expect(record.initializeThread().messages[0].thinking_timing).toEqual({ started_at_ms: started });
      record.apply(record.initializeThread(), append());
      vi.setSystemTime(started + 9000);
      // Canonical installation may replace the draft creation timestamp.
      const sealed = { ...thinking, live: false, text: '中文', created_at: new Date(started + 9000).toISOString(),
        body: { field: 'reasoning', source_id: thinking.id, bytes: 10, preview_bytes: 6 } };
      const update = { ...append(2), items: [{ kind: 'replace' as const, item_id: thinking.id, item: sealed }] };
      record.apply(record.initializeThread(), update);
      const expected = { started_at_ms: started, ended_at_ms: started + 9000 };
      expect(record.initializeThread().messages[0].thinking_timing).toEqual(expected);
      vi.setSystemTime(started + 120_000);
      expect(record.hydrate(sealed, { ...sealed, body: undefined, text: '中文🌸' })).toBe(true);
      expect(record.initializeThread().messages[0].thinking_timing).toEqual(expected);
      const history = { ...live, view_version: 4, items: [sealed] };
      const refreshed = applyFlowerRuntimeCurrentView(record.initializeThread(), history);
      expect(refreshed.messages[0].thinking_timing).toEqual(expected);
      const reconnected = createRuntimeThreadRecord(history, applyFlowerRuntimeCurrentView(initial, history), record);
      expect(reconnected.initializeThread().messages[0].thinking_timing).toEqual(expected);
      expect(applyFlowerRuntimeCurrentView(initial, history).messages[0].thinking_timing).toBeUndefined();
      const otherRun = { ...history, items: [{ ...sealed, run_id: 'other-run' }] };
      expect(applyFlowerRuntimeCurrentView(refreshed, otherRun).messages[0].thinking_timing).toBeUndefined();
      const accepted = applyFlowerRuntimeCurrentView(projected, history);
      vi.setSystemTime(started + 180_000);
      const delayed = createRuntimeThreadRecord(history, accepted, createRuntimeThreadRecord(live, projected));
      expect(delayed.initializeThread().messages[0].thinking_timing).toEqual(accepted.messages[0].thinking_timing);
      const resumed = applyFlowerRuntimeCurrentView(refreshed, { ...live, view_version: 5 });
      expect(resumed.messages[0].thinking_timing).toEqual({ started_at_ms: started });
    } finally { vi.useRealTimers(); }
  });

  it('appends using UTF-8 offsets and retains message and list identity', () => {
    const { record } = fixture();
    const thread = record.initializeThread();
    const message = thread.messages[0];
    const next = record.apply(thread, append())!.thread;
    expect(next.messages).toBe(thread.messages);
    expect(next.messages[0]).toBe(message);
    expect(next.messages[0].content).toBe('中文🌸!');
    expect(record.apply(next, append())).toBeUndefined();
    expect(record.apply(next, append(2, 'a', 11))!.thread.messages[0].content).toBe('中文🌸!a');
  });
  it('rejects gaps, stale execution, and UTF-16 offsets without partial mutation', () => {
    const { record } = fixture(); const thread = record.initializeThread();
    for (const value of [append(3), append(1, '!', 4), { ...append(), run_id: 'old' }, { ...append(), items: [...append().items!, { kind: 'remove' as const, item_id: 'missing' }] }]) {
      expect(() => record.apply(thread, value)).toThrow();
      expect(record.version).toBe(1); expect(thread.messages[0].content).toBe('中文🌸');
    }
    expect(record.apply(thread, append())!.thread.messages[0].content).toBe('中文🌸!');
  });
  it('recovers offset gaps across presentation frames while rejecting invalid identities', () => {
    const { record } = fixture(); const thread = record.initializeThread();
    expect(() => record.apply(thread, append(1, '!', 4))).toThrow(FlowerLiveSyncError);
    for (const value of [{ ...append(), run_id: 'old' }, append(1, '!', -1)]) {
      try { record.apply(thread, value); throw new Error('accepted invalid update'); }
      catch (error) { expect(error).not.toBeInstanceOf(FlowerLiveSyncError); }
    }
    expect(record.version).toBe(1);
    expect(thread.messages[0].content).toBe('中文🌸');
  });
  it('does not enumerate historical presentation or unrelated components on an append', () => {
    const { record } = fixture(); const thread = record.initializeThread();
    const guarded = new Proxy(thread.messages, { get(target, key, receiver) {
      if (key === Symbol.iterator || ['map', 'filter', 'find', 'forEach', 'some'].includes(String(key))) throw new Error('historical traversal');
      return Reflect.get(target, key, receiver);
    } });
    expect(record.apply({ ...thread, messages: guarded }, append())!.thread.messages[0].content).toBe('中文🌸!');
  });
  it('distinguishes unchanged and cleared components and preserves terminal outcome', () => {
    const { record } = fixture(); const thread = record.initializeThread();
    const ended: FlowerRuntimeUpdate = { ...append(), facts: { activity: 'idle', attention: {}, queue_count: 0, last_outcome: 'completed' }, items: [], goal: { value: null }, interactions: { value: [] }, queue: { value: [] } };
    const next = record.apply(thread, ended)!.thread;
    expect(next.status).toBe('success'); expect(next.run_progress).toBeNull(); expect(next.goal).toBeUndefined();
    expect(next.queued_turns).toEqual([]); expect(next.approval_actions).toEqual([]);
  });
});

describe('bounded history body residency', () => {
  it.each(['inline', 'hydrated', 'trimmed'] as const)('keeps complete %s canonical text across different preview budgets', mode => {
    const { current, initial } = fixture();
    const full = { ...current.items![0], canonical_ordinal: 4, live: false, text: '中文🌸' };
    const body = { field: 'content', source_id: full.id, bytes: mode === 'trimmed' ? 12 : 10, preview_bytes: 6 };
    const preview = { ...full, text: '中文', body };
    const load = (item: typeof full | typeof preview, previous?: ReturnType<typeof createRuntimeThreadRecord>) => {
      const page = { ...current, items: [item] };
      return createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page), previous);
    };
    const opened = load(mode === 'inline' ? full : preview);
    if (mode !== 'inline') expect(opened.appendBody({ ...body, thread_id: 'thread', item_id: full.id,
      bytes: 10, offset_bytes: 6, through_bytes: 10, text: '🌸' })).toBe('applied');
    const smaller = { ...preview, text: '中', body: { ...body, preview_bytes: 3 } };
    const paged = load(smaller, opened);
    expect(paged.previewItem(full.id)).toEqual(smaller);
    expect(paged.item(full.id)?.body).toBeUndefined();
    expect(paged.initializeThread().messages[0]).toMatchObject({ content: full.text });
    expect(paged.initializeThread().messages[0].body_pending).toBeUndefined();
  });

  it.each(['source', 'position', 'prefix', 'extent'] as const)('restarts the canonical read on mismatch: %s', mismatch => {
    const { current, initial } = fixture();
    const full = { ...current.items![0], canonical_ordinal: 4, live: false, text: '中文🌸' };
    const page = { ...current, items: [full] };
    const opened = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const preview = { ...full, text: mismatch === 'prefix' ? '花' : '中', canonical_ordinal: mismatch === 'position' ? 5 : 4,
      body: { field: 'content', source_id: mismatch === 'source' ? 'different' : full.id, bytes: mismatch === 'extent' ? 9 : 10, preview_bytes: 3 } };
    const next = { ...page, items: [preview] };
    const paged = createRuntimeThreadRecord(next, applyFlowerRuntimeCurrentView(initial, next), opened);
    expect(paged.item(full.id)?.body).toEqual(preview.body);
    expect(paged.bodyOffset(full.id)).toBe(3);
  });

  it('retains an expanded immutable body across an identical baseline without another fetch', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], live: false, text: '中文', body: { field: 'content' as const, source_id: 'one', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const first = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    expect(first.hydrate(preview, { ...preview, body: undefined, text: '中文🌸' })).toBe(true);
    expect(first.previewItem('one')).toEqual(preview);
    expect(first.initializeThread().messages[0].body_pending).toBeUndefined();
    const next = createRuntimeThreadRecord({ ...page, view_version: 2 }, applyFlowerRuntimeCurrentView(initial, page), first);
    expect(next.item('one')!.text).toBe('中文🌸');
    expect(next.previewItem('one')).toEqual(preview);
    expect(next.initializeThread().messages[0].content).toBe('中文🌸');
    expect(next.initializeThread().messages[0].body_pending).toBeUndefined();
  });
  it('accepts an in-flight prefix while preserving the newer body extent', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], text: '中文', body: { field: 'content' as const, source_id: 'one', run_id: 'run', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'body', item_id: 'one', body: { ...preview.body, bytes: 11 } }] });
    expect(record.initializeThread().messages[0].body_pending?.bytes).toBe(11);
    expect(record.hydrate(preview, { ...preview, body: undefined, text: '中文🌸' })).toBe(true);
    expect(record.previewItem('one')?.text).toBe('中文');
    expect(record.previewItem('one')?.body?.bytes).toBe(11);
    expect(record.initializeThread().messages[0].content).toBe('中文🌸');
    expect(record.initializeThread().messages[0].body_pending?.bytes).toBe(11);
  });
});


describe('history page anchors', () => {
  it.each(['thread_id', 'turn_id', 'run_id', 'role'] as const)('does not reuse a message across a changed %s', field => {
    const { current, initial, record } = fixture();
    const before = record.initializeThread().messages[0];
    const next = { ...current, view_version: 2, items: [{ ...current.items![0], text: '中文🌸 next' }] };
    if (field === 'thread_id') next.thread_id = 'another-thread';
    else if (field === 'role') next.items[0].kind = 'user';
    else next.items[0][field] = 'another';
    const refreshed = createRuntimeThreadRecord(next, applyFlowerRuntimeCurrentView({ ...initial, thread_id: next.thread_id }, next), record);
    expect(refreshed.initializeThread().messages[0]).not.toBe(before);
    expect(before.content).toBe('中文🌸');
  });

  it('keeps an overlapping live message mounted when a window baseline advances its text', () => {
    const { current, initial, record } = fixture();
    const before = record.initializeThread().messages[0];
    const next = { ...current, view_version: 2, items: [{ ...current.items![0], text: '中文🌸 next' }] };
    const refreshed = createRuntimeThreadRecord(next, applyFlowerRuntimeCurrentView(initial, next), record);
    expect(refreshed.initializeThread().messages[0]).toBe(before);
    expect(before.content).toBe('中文🌸 next');
    refreshed.apply(refreshed.initializeThread(), append(2, '!', 15));
    expect(before.content).toBe('中文🌸 next!');
    expect(before.text_source?.read(0)).toEqual([' next', '!']);
  });

  it('advances page edges with accepted membership changes', () => {
    const { current, initial } = fixture();
    const page = { ...current, window: { first_item_id: 'one', last_item_id: 'one', has_before: true, has_after: false } };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'add', item_id: 'two', item: { ...current.items![0], id: 'two', ordinal: 2 } }] });
    expect(record.initializeThread().history_window).toEqual({ first_item_id: 'one', last_item_id: 'two', has_before: true, has_after: false });
    record.apply(record.initializeThread(), { ...append(2), items: [{ kind: 'remove', item_id: 'one' }] });
    expect(record.initializeThread().history_window?.first_item_id).toBe('two');
  });
});


describe('continuous visible bodies', () => {
  it('publishes a complete same-source preview after staging a sealed chunk', () => {
    const { current, initial } = fixture();
    const item = { ...current.items![0], text: '中文', body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 11, preview_bytes: 6 } };
    const page = { ...current, items: [item] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const sealed = { ...item, live: false };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: sealed }] });
    expect(record.appendBody({ ...item.body, thread_id: 'thread', item_id: 'one', offset_bytes: 6, through_bytes: 11, text: '🌸' })).toBe('applied');
    expect(record.initializeThread().messages[0].content).toBe('中文');
    const complete = { ...sealed, text: '中文🌸!', body: { ...item.body, preview_bytes: 11 } };
    record.apply(record.initializeThread(), { ...append(2), items: [{ kind: 'replace', item_id: 'one', item: complete }] });
    expect(record.initializeThread().messages[0].content).toBe('中文🌸!');
    expect(record.initializeThread().messages[0].body_pending).toBeUndefined();
    const refreshed = createRuntimeThreadRecord({ ...page, view_version: 4, items: [complete] }, applyFlowerRuntimeCurrentView(initial, { ...page, items: [complete] }), record);
    expect(refreshed.initializeThread().messages[0].content).toBe('中文🌸!');
    expect(refreshed.initializeThread().messages[0].body_pending).toBeUndefined();
  });

  it('validates raced UTF-8 overlap and resumes only from the current prefix', () => {
    const { current, initial } = fixture();
    const item = { ...current.items![0], text: '中文',
      body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 15, preview_bytes: 6 } };
    const page = { ...current, items: [item] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const replacement = { ...item, live: false, text: '中文🌸', body: { ...item.body, preview_bytes: 10 } };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: replacement }] });
    const chunk = { thread_id: 'thread', item_id: 'one', ...item.body, offset_bytes: 6, through_bytes: 15, text: '🌸done' };
    expect(record.appendBody(chunk)).toBe('covered');
    expect(record.bodyOffset('one')).toBe(10);
    expect(record.initializeThread().messages[0].body_pending?.retained).toBe(true);
    expect(() => record.appendBody({ ...chunk, text: '🌻done' })).toThrow('conflicts with its cached prefix');
    expect(() => record.appendBody({ ...chunk, offset_bytes: 7, text: '' })).toThrow('invalid body chunk extent');
    expect(() => record.appendBody({ ...chunk, offset_bytes: 11, text: 'done' })).toThrow('invalid body chunk extent');
    expect(() => record.appendBody({ ...chunk, text: '' })).toThrow('invalid body chunk extent');
    expect(() => record.appendBody({ ...chunk, text: 'x'.repeat(16385), through_bytes: 20000, bytes: 20000 })).toThrow('invalid body chunk extent');
    expect(record.item('one')?.text).toBe('中文🌸');
    expect(record.appendBody({ ...chunk, offset_bytes: 10, text: 'done!' })).toBe('applied');
    expect(record.item('one')?.text).toBe('中文🌸done!');
    expect(record.initializeThread().messages[0].body_pending).toBeUndefined();
  });

  it('rejects inconsistent same-source previews without publishing a partial update', () => {
    const { current, initial } = fixture();
    const item = { ...current.items![0], text: '中文', body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [item] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    for (const replacement of [{ ...item, text: 'changed' }, { ...item, text: '中文🌸' },
      { ...item, text: '中文🌸!', body: { ...item.body, preview_bytes: 11 } }]) {
      expect(() => record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: replacement }] })).toThrow('Flower contract error');
      expect(record.version).toBe(1);
      expect(record.item('one')?.text).toBe('中文');
    }
  });

  it.each(['assistant', 'thinking'] as const)('settles a longer same-source %s preview before its final chunk returns', kind => {
    const { current, initial } = fixture();
    const text = '测'.repeat(15) + '。';
    const field = kind === 'thinking' ? 'reasoning' : 'content';
    const item = { ...current.items![0], kind, text: text.slice(0, -1),
      body: { field, source_id: 'one', run_id: 'run', bytes: 48, preview_bytes: 45 } };
    const page = { ...current, items: [item] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const sealed = { ...item, live: false, text, body: { ...item.body, preview_bytes: 48 } };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: sealed }] });
    expect(record.bodyOffset('one')).toBe(48);
    expect(record.initializeThread().messages[0].body_pending).toBeUndefined();
    expect(record.item('one')?.body).toBeUndefined();
    expect(record.appendBody({ thread_id: 'thread', item_id: 'one', ...item.body, offset_bytes: 45, through_bytes: 48, text: '。' })).toBe('covered');
    const message = record.initializeThread().messages[0];
    expect(kind === 'thinking' ? message.blocks?.[0] : message.content).toEqual(kind === 'thinking' ? { type: 'thinking', content: text } : text);
    expect(message.body_pending).toBeUndefined();
    // The locator must survive completion so later growth keeps its source.
    record.apply(record.initializeThread(), { ...append(2), items: [{ kind: 'body', item_id: 'one', body: { ...item.body, bytes: 52 } }] });
    expect(record.appendBody({ thread_id: 'thread', item_id: 'one', ...item.body, bytes: 52, offset_bytes: 48, through_bytes: 52, text: '🌸' })).toBe('applied');
    expect(record.item('one')?.text).toBe(text + '🌸');
  });

  it.each(['assistant', 'user', 'thinking'] as const)('publishes a cold sealed %s body only after all chunks arrive, including reconnect', kind => {
    const { current, initial } = fixture();
    const parts = [['# Stable', '', ''].join(String.fromCharCode(10)),
      ['| Item | Value |', '| --- | --- |', '| A | 1 |', '', '```ts', ''].join(String.fromCharCode(10)),
      ['const ready = true;', '```', '', '- Complete list', ''].join(String.fromCharCode(10))];
    const full = parts.join('');
    const bytes = new TextEncoder().encode(full).length;
    const field = kind === 'thinking' ? 'reasoning' : 'content';
    const item = { ...current.items![0], kind, live: false, text: parts[0],
      body: { field, source_id: 'sealed', bytes, preview_bytes: parts[0].length } };
    const page = { ...current, items: [item] };
    let record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const visibleText = () => kind === 'thinking'
      ? (record.initializeThread().messages[0].blocks?.[0] as { content: string }).content
      : record.initializeThread().messages[0].content;
    const chunk = { thread_id: 'thread', item_id: 'one', field, source_id: 'sealed', bytes, through_bytes: bytes };
    expect(record.appendBody({ ...chunk, offset_bytes: parts[0].length, text: parts[1] })).toBe('applied');
    expect(visibleText()).toBe(parts[0]);
    expect(record.initializeThread().messages[0].body_pending?.retained).not.toBe(true);
    record = createRuntimeThreadRecord({ ...page, view_version: 2 }, applyFlowerRuntimeCurrentView(initial, page), record);
    expect(visibleText()).toBe(parts[0]);
    expect(record.initializeThread().messages[0].body_pending?.retained).not.toBe(true);
    expect(record.bodyOffset('one')).toBe(parts[0].length + parts[1].length);
    expect(record.appendBody({ ...chunk, offset_bytes: record.bodyOffset('one')!, text: parts[2] })).toBe('applied');
    expect(visibleText()).toBe(full);
    expect(record.initializeThread().messages[0].body_pending).toBeUndefined();
  });

  it('stages a sealed source independently of longer live text until its bounded read completes', () => {
    const { current, initial } = fixture();
    const liveText = '中文🌸' + 'draft '.repeat(30);
    const live = { ...current.items![0], text: liveText, body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 200, preview_bytes: 10 } };
    const page = { ...current, items: [live] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const sealed = { ...live, live: false, canonical_ordinal: 4, text: '中文', body: { field: 'content', source_id: 'one', bytes: 14, preview_bytes: 6 } };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: sealed }] });
    expect(record.bodyOffset('one')).toBe(6);
    expect(record.initializeThread().messages[0].content).toBe(liveText);
    const chunk = { thread_id: 'thread', item_id: 'one', field: 'content', source_id: 'one', bytes: 14, offset_bytes: 6, through_bytes: 14, text: '🌸' };
    expect(record.appendBody(chunk)).toBe('applied');
    expect(record.bodyOffset('one')).toBe(10);
    expect(record.initializeThread().messages[0].content).toBe(liveText);
    // An unchanged canonical baseline must retain the in-flight read prefix.
    const refreshed = createRuntimeThreadRecord({ ...page, view_version: 3, items: [sealed] }, applyFlowerRuntimeCurrentView(initial, { ...page, items: [sealed] }), record);
    expect(refreshed.bodyOffset('one')).toBe(10);
    expect(refreshed.appendBody({ ...chunk, offset_bytes: 10, text: 'done' })).toBe('applied');
    expect(refreshed.initializeThread().messages[0].content).toBe('中文🌸done');
    expect(refreshed.initializeThread().messages[0].body_pending).toBeUndefined();
    expect(refreshed.retainedItem(sealed)?.bytes).toBe(14);
  });

  it.each(['assistant', 'thinking'] as const)('stages a new %s source after fully loaded live text and rejects its late chunks', (kind) => {
    const { current, initial } = fixture();
    const field = kind === 'thinking' ? 'reasoning' : 'content';
    const live = { ...current.items![0], kind, text: '中文draft' };
    const page = { ...current, items: [live] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const sealed = { ...live, live: false, text: '中文', body: { field, source_id: 'sealed', bytes: 11, preview_bytes: 6 } };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: sealed }] });
    expect(record.bodyOffset('one')).toBe(6);
    const chunk = { thread_id: 'thread', item_id: 'one', field, source_id: 'sealed', bytes: 11, offset_bytes: 6, through_bytes: 11, text: 'final' };
    expect(record.appendBody({ ...chunk, run_id: 'run' })).toBe('superseded');
    expect(record.appendBody(chunk)).toBe('applied');
    const message = record.initializeThread().messages[0];
    expect(kind === 'thinking' ? message.blocks?.[0] : message.content).toEqual(kind === 'thinking' ? { type: 'thinking', content: '中文final' } : '中文final');
    expect(message.body_pending).toBeUndefined();
  });

  it('rejects a late full-item response after its canonical locator changes', () => {
    const { current, initial } = fixture();
    const first = { ...current.items![0], live: false, text: '中文', body: { field: 'content', source_id: 'old', bytes: 11, preview_bytes: 6 } };
    const page = { ...current, items: [first] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const replacement = { ...first, body: { ...first.body, source_id: 'new' } };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: replacement }] });
    expect(record.hydrate(first, { ...first, body: undefined, text: '中文stale' })).toBe(false);
    expect(record.hydrate(record.item('one')!, { ...replacement, body: undefined, text: '中文final' })).toBe(true);
    expect(record.initializeThread().messages[0].content).toBe('中文final');
  });

  it('revalidates changed source text even when the old offset fits the sealed extent', () => {
    const { current, initial } = fixture();
    const live = { ...current.items![0], text: '中文draft', body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 40, preview_bytes: 6 } };
    const page = { ...current, items: [live] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const sealed = { ...live, live: false, text: '中文', body: { field: 'content', source_id: 'one', bytes: 16, preview_bytes: 6 } };
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'replace', item_id: 'one', item: sealed }] });
    expect(record.bodyOffset('one')).toBe(6);
    expect(record.appendBody({ thread_id: 'thread', item_id: 'one', field: 'content', source_id: 'one', bytes: 16, offset_bytes: 6, through_bytes: 16, text: 'final text' })).toBe('applied');
    expect(record.initializeThread().messages[0].content).toBe('中文final text');
  });

  it('keeps an ahead-of-observation read and settles trimmed canonical output once', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], text: '中文', body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    expect(record.hydrate(preview, { ...preview, body: undefined, text: '中文🌸!!  ' })).toBe(true);
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'body', item_id: 'one', body: { ...preview.body, bytes: 11 } }] });
    expect(record.initializeThread().messages[0].content).toBe('中文🌸!!  ');
    expect(record.initializeThread().messages[0].body_pending).toBeUndefined();
    const canonical = { ...preview, live: false, canonical_ordinal: 2, body: { ...preview.body, run_id: undefined, bytes: 14 } };
    record.apply(record.initializeThread(), { ...append(2), items: [{ kind: 'replace', item_id: 'one', item: canonical }] });
    expect(record.hydrate(preview, { ...preview, body: undefined, text: '中文🌸wrong' })).toBe(false);
    expect(record.hydrate(record.item('one')!, { ...canonical, body: undefined, text: '中文🌸!!' })).toBe(true);
    expect(record.initializeThread().messages[0].content).toBe('中文🌸!!');
    expect(record.initializeThread().messages[0].body_pending).toBeUndefined();
  });
  it('advances only missing UTF-8 bytes and rejects duplicate or obsolete chunks', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], text: '中文', body: { field: 'content', source_id: 'one', run_id: 'run', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    const messages = record.initializeThread().messages;
    record.apply(record.initializeThread(), { ...append(), items: [{ kind: 'body', item_id: 'one', body: { ...preview.body, bytes: 11 } }] });
    const chunk = { thread_id: 'thread', item_id: 'one', field: 'content', bytes: 11, run_id: 'run', source_id: 'one', offset_bytes: 6, through_bytes: 10, text: '🌸' };
    expect(record.appendBody({ ...chunk, run_id: 'obsolete' })).toBe('superseded');
    expect(record.appendBody(chunk)).toBe('applied');
    expect(record.appendBody(chunk)).toBe('covered');
    expect(record.bodyOffset('one')).toBe(10);
    expect(record.initializeThread().messages).toBe(messages);
    expect(messages[0].body_pending?.bytes).toBe(11);
    expect(record.appendBody({ ...chunk, offset_bytes: 10, through_bytes: 11, text: '!' })).toBe('applied');
    expect(messages[0].content).toBe('中文🌸!');
    expect(messages[0].body_pending).toBeUndefined();
    expect(messages[0].text_source!.read(0)).toEqual(['🌸', '!']);
    const canonical = { ...preview, live: false, canonical_ordinal: 4, body: { ...preview.body, run_id: undefined, bytes: 11 } };
    record.apply(record.initializeThread(), { ...append(2), items: [{ kind: 'replace', item_id: 'one', item: canonical }] });
    expect(record.initializeThread().messages[0]).toBe(messages[0]);
    expect(messages[0].content).toBe('中文🌸!');
    expect(messages[0].body_pending?.retained).toBe(true);
    expect(record.appendBody({ ...chunk, offset_bytes: 11, through_bytes: 12, text: '?' })).toBe('superseded');
    expect(record.hydrate(record.item('one')!, { ...canonical, body: undefined, text: '中文🌸!' })).toBe(true);
    expect(messages[0].body_pending).toBeUndefined();
  });

  it('settles an already retained canonical prefix at its exact presentation end', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], live: false, canonical_ordinal: 4, text: '中文', body: { field: 'content', source_id: 'one', bytes: 100, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    expect(record.appendBody({ thread_id: 'thread', item_id: 'one', field: 'content', source_id: 'one', bytes: 6, offset_bytes: 6, through_bytes: 6, text: '' })).toBe('applied');
    expect(record.item('one')?.body).toBeUndefined();
    expect(record.item('one')?.text).toBe('中文');
  });
  it('resumes canonical user and assistant text with exact locator identities', () => {
    for (const kind of ['user', 'assistant'] as const) {
      const { current, initial } = fixture();
      const body = { field: 'content', ...(kind === 'user' ? { entry_id: 'one' } : { source_id: 'one' }), bytes: 10, preview_bytes: 6 };
      const preview = { ...current.items![0], kind, live: false, canonical_ordinal: 4, text: '中文', body };
      const page = { ...current, items: [preview] };
      const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
      const chunk = { thread_id: 'thread', item_id: 'one', ...body, bytes: 10, offset_bytes: 6, through_bytes: 10, text: '🌸' };
      expect(record.appendBody({ ...chunk, entry_id: 'wrong' })).toBe('superseded');
      expect(record.appendBody(chunk)).toBe('applied');
      expect(record.item('one')?.text).toBe('中文🌸');
      expect(record.item('one')?.body).toBeUndefined();
    }
  });
  it('keeps accepted live text and message identity while its body grows', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], text: '中文', body: { field: 'content' as const, source_id: 'one', run_id: 'run', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    expect(record.hydrate(preview, { ...preview, body: undefined, text: '中文🌸' })).toBe(true);
    const message = record.initializeThread().messages[0];
    const messages = record.initializeThread().messages;
    const encode = vi.spyOn(TextEncoder.prototype, 'encode');
    encode.mockClear();
    try {
      for (let version = 1; version <= 2000; version++) {
        record.apply(record.initializeThread(), { ...append(version), items: [{ kind: 'body', item_id: 'one', body: { ...preview.body, bytes: 10 + version } }] });
        expect(record.initializeThread().messages).toBe(messages);
        expect(record.initializeThread().messages[0]).toBe(message);
        expect(message.content).toBe('中文🌸');
        expect(message.body_pending).toMatchObject({ retained: true, bytes: 10 + version });
      }
      expect(encode).not.toHaveBeenCalled();
    } finally { encode.mockRestore(); }
  });

  it('retains expanded live text across an identical authoritative baseline', () => {
    const { current, initial } = fixture();
    const preview = { ...current.items![0], text: '中文', body: { field: 'content' as const, source_id: 'one', run_id: 'run', bytes: 10, preview_bytes: 6 } };
    const page = { ...current, items: [preview] };
    const record = createRuntimeThreadRecord(page, applyFlowerRuntimeCurrentView(initial, page));
    record.hydrate(preview, { ...preview, body: undefined, text: '中文🌸' });
    const next = createRuntimeThreadRecord({ ...page, view_version: 2 }, applyFlowerRuntimeCurrentView(initial, page), record);
    expect(next.initializeThread().messages[0].content).toBe('中文🌸');
    expect(next.initializeThread().messages[0].body_pending).toBeUndefined();
  });
});


describe('visited history presentation', () => {
  it('retains confirmed archived process across a new run without carrying old final facts', () => {
    const { current, initial } = fixture();
    const make = (id: string, ordinal: number) => ({ ...current.items![0], id, ordinal, canonical_ordinal: ordinal * 10, live: false, text: id });
    const one = make('one', 1), oldFinal = make('old-final', 2), shared = make('shared', 3);
    const turn = { turn_id: 'turn', run_id: 'run', started_at: '2026-10-11T12:00:00Z', elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0,
      intermediate_item_ids: ['one', 'shared'], final_item_ids: ['old-final'], final_boundary_complete: true,
      outcome: 'completed' as const, ended_at: '2026-10-11T12:00:00Z' };
    const firstPage = { ...current, turns: [turn], items: [one, oldFinal, shared], window: { leaf_id: 'before', first_item_id: one.id, last_item_id: shared.id, has_before: false, has_after: false } };
    const first = createRuntimeThreadRecord(firstPage, applyFlowerRuntimeCurrentView(initial, firstPage));
    const nextItem = { ...make('new-progress', 4), run_id: 'new-run' };
    const nextPage = { ...current, run_id: 'new-run', turns: [{ ...turn, run_id: 'new-run', intermediate_item_ids: ['new-progress'],
      final_item_ids: [], final_boundary_complete: false, outcome: undefined, ended_at: undefined }],
      items: [shared, nextItem], window: { ...firstPage.window, leaf_id: 'after', first_item_id: shared.id, last_item_id: nextItem.id, has_before: true } };
    const next = createRuntimeThreadRecord(nextPage, applyFlowerRuntimeCurrentView(initial, nextPage), first);
    expect(next.initializeThread().turns![0].intermediate_item_ids).toEqual(['one', 'new-progress']);
    expect(next.initializeThread().turns![0].final_item_ids).toEqual([]);
    expect(next.initializeThread().turns![0].final_boundary_complete).toBe(false);
    expect(next.readingItemIDs()).toEqual(['one', 'old-final', 'shared', 'new-progress']);
    const replaced = { ...nextPage, items: [nextItem] };
    const withoutPrefix = createRuntimeThreadRecord(replaced, applyFlowerRuntimeCurrentView(initial, replaced), first);
    expect(withoutPrefix.initializeThread().turns![0].intermediate_item_ids).toEqual(['new-progress']);
  });

  it('retains only the canonically confirmed prefix when live publication advances or replaces the leaf', () => {
    const { current, initial } = fixture();
    const make = (id: string, ordinal: number) => ({ ...current.items![0], id, ordinal, canonical_ordinal: ordinal * 10, live: false, text: id });
    const one = make('one', 1), two = make('two', 2), old = make('old-suffix', 3);
    const firstPage = { ...current, items: [one, two, old], window: { leaf_id: 'before', first_item_id: one.id, last_item_id: old.id, has_before: false, has_after: false } };
    const first = createRuntimeThreadRecord(firstPage, applyFlowerRuntimeCurrentView(initial, firstPage));
    const identity = first.initializeThread().messages[0];
    const replacement = make('replacement', 3);
    const nextPage = { ...current, items: [two, replacement], window: { ...firstPage.window, leaf_id: 'after', first_item_id: two.id, last_item_id: replacement.id, has_before: true } };
    const next = createRuntimeThreadRecord(nextPage, applyFlowerRuntimeCurrentView(initial, nextPage), first);
    expect(next.readingItemIDs()).toEqual(['one', 'two', 'replacement']);
    expect(next.initializeThread().messages[0]).toBe(identity);
    expect(next.initializeThread().history_window?.has_before).toBe(false);
    expect(next.initializeThread().history_window?.leaf_id).toBe('after');
  });

  it('keeps hydrated history when the observed window moves away and back', () => {
    const { current, initial } = fixture();
    const one = { ...current.items![0], live: false, text: '中文', body: { field: 'content', source_id: 'one', bytes: 10, preview_bytes: 6 } };
    const window = { leaf_id: 'stable-leaf', first_item_id: 'one', last_item_id: 'one', has_before: false, has_after: true };
    const firstPage = { ...current, items: [one], window };
    const first = createRuntimeThreadRecord(firstPage, applyFlowerRuntimeCurrentView(initial, firstPage));
    first.hydrate(one, { ...one, text: '中文🌸', body: undefined });
    const identity = first.initializeThread().messages[0];
    const two = { ...one, id: 'two', ordinal: 2, body: undefined, text: 'Second' };
    const secondPage = { ...current, items: [two], window: { ...window, first_item_id: 'two', last_item_id: 'two', has_before: true, has_after: false } };
    const second = createRuntimeThreadRecord(secondPage, applyFlowerRuntimeCurrentView(initial, secondPage), first);
    expect(second.itemIDs()).toEqual(['two']);
    expect(second.initializeThread().messages.map(message => message.id)).toEqual(['one', 'two']);
    expect(second.initializeThread().messages[0]).toBe(identity);
    expect(second.initializeThread().history_window).toEqual({ ...window, last_item_id: 'two', has_after: false });
    const returned = createRuntimeThreadRecord(firstPage, applyFlowerRuntimeCurrentView(initial, firstPage), second);
    expect(returned.bodyOffset('one')).toBe(10);
    expect(returned.item('one')?.body).toBeUndefined();
    expect(returned.initializeThread().messages[0]).toBe(identity);
    const changed = { ...secondPage, window: { ...secondPage.window, leaf_id: 'other-leaf' } };
    const replaced = createRuntimeThreadRecord(changed, applyFlowerRuntimeCurrentView(initial, changed), returned);
    expect(replaced.initializeThread().messages.map(message => message.id)).toEqual(['two']);
  });
});


it('accepts published bounded canonical text through snapshots, deltas and complete body hydration', () => {
  const current = boundedPreview as unknown as FlowerRuntimeCurrentView;
  const base = fixture().initial;
  const record = createRuntimeThreadRecord(current, applyFlowerRuntimeCurrentView(base, current));
  const initialMessages = [...record.initializeThread().messages];
  // The original incident stopped in delta turn validation, not only bootstrap.
  const update: FlowerRuntimeUpdate = { thread_id: 'thread', turn_id: 'turn', run_id: 'run', base_version: 1, view_version: 2,
    facts: { activity: 'idle', attention: {}, queue_count: 0 }, items: [], turns: { value: current.turns! } };
  const pending = current.items![0];
  expect(record.appendBody({ ...pending.body!, thread_id: 'thread', item_id: pending.id,
    offset_bytes: pending.body!.preview_bytes, through_bytes: pending.body!.bytes, text: '\n'.repeat(256) })).toBe('applied');
  record.apply(record.initializeThread(), { ...update, items: [{ kind: 'replace', item_id: pending.id, item: { ...pending, created_at: '2026-11-03T00:00:00Z' } }] });
  expect(record.version).toBe(2);
  expect(record.initializeThread().messages[0]).toBe(initialMessages[0]);
  for (const item of current.items!) {
    const full = '\n'.repeat(2048) + (item.id === 'final' ? 'Final answer.' : 'Intermediate observation.');
    expect(record.appendBody({ ...item.body!, thread_id: 'thread', item_id: item.id,
      offset_bytes: record.bodyOffset(item.id)!, through_bytes: item.body!.bytes,
      text: full.slice(record.bodyOffset(item.id)!) })).toBe('applied');
    expect(record.item(item.id)?.text).toBe(full);
    expect(record.initializeThread().messages.find(message => message.id === item.id)?.body_pending).toBeUndefined();
  }
  const accepted = record.initializeThread();
  expect(() => record.apply(accepted, { ...update, base_version: 2, view_version: 3,
    turns: { value: [{ ...current.turns![0], intermediate_item_ids: ['missing-private-source'] }] } })).toThrow(/canonical turn presentation/);
  expect(record.version).toBe(2);
  expect(record.initializeThread().messages).toEqual(accepted.messages);
  expect(record.initializeThread().turns).toEqual(accepted.turns);
});


it('retains exact cached whitespace extents when a live body grows alongside canonical membership', () => {
  const { initial } = fixture();
  const published = boundedPreview as unknown as FlowerRuntimeCurrentView;
  const item = { ...published.items![0], live: true, body: { ...published.items![0].body!, run_id: 'run' } };
  const current: FlowerRuntimeCurrentView = { ...published, items: [item], turns: [{ ...published.turns![0], final_item_ids: [] }] };
  const record = createRuntimeThreadRecord(current, applyFlowerRuntimeCurrentView(initial, current));
  record.appendBody({ ...item.body, thread_id: 'thread', item_id: item.id, offset_bytes: 1024, through_bytes: item.body.bytes, text: '\n'.repeat(256) });
  record.apply(record.initializeThread(), { thread_id: 'thread', turn_id: 'turn', run_id: 'run', base_version: 1, view_version: 2,
    facts: { activity: 'idle', attention: {}, queue_count: 0 }, turns: { value: current.turns! },
    items: [{ kind: 'body', item_id: item.id, body: { ...item.body, bytes: item.body.bytes + 100 } }] });
  expect(record.item(item.id)?.body?.preview_bytes).toBe(1280);
  expect(record.version).toBe(2);
});


it('admits a new host-work turn atomically through a live delta and reconnect baseline', () => {
  const completed = hostWorkDetail.current as unknown as FlowerRuntimeCurrentView;
  const first = completed.turns![0];
  const baseline: FlowerRuntimeCurrentView = { ...completed, turn_kind: undefined, turn_id: first.turn_id, run_id: first.run_id,
    turns: [first], items: completed.items!.slice(0, -1) };
  const initial = applyFlowerRuntimeCurrentView({ ...fixture().initial, thread_id: completed.thread_id }, baseline);
  const record = createRuntimeThreadRecord(baseline, initial);
  const final = completed.items!.at(-1)!;
  const update: FlowerRuntimeUpdate = { thread_id: completed.thread_id, turn_id: completed.turn_id!, run_id: completed.run_id!,
    base_version: 1, view_version: 2, facts: { activity: 'idle', attention: {}, queue_count: 0,
      turn_kind: 'host_work_continuation', last_outcome: 'completed' },
    items: [{ kind: 'add', item_id: final.id, item: final }], turns: { value: completed.turns! } };
  record.apply(initial, update);
  const accepted = record.initializeThread();
  expect(accepted.turns).toEqual(completed.turns);
  expect(accepted.current_execution?.turn_kind).toBe('host_work_continuation');
  expect(accepted.messages.filter(message => message.role === 'user')).toHaveLength(1);
  expect(accepted.messages.at(-1)?.content).toBe('COMPLETE_7319 received.');
  const reconnect = { ...completed, view_version: 2 };
  const restored = createRuntimeThreadRecord(reconnect, applyFlowerRuntimeCurrentView(accepted, reconnect), record);
  expect(restored.initializeThread().messages.map(message => message.id)).toEqual(accepted.messages.map(message => message.id));
  expect(restored.initializeThread().turns).toEqual(completed.turns);
  expect(() => record.apply(accepted, { ...update, base_version: 2, view_version: 3, items: [],
    turns: { value: [{ ...completed.turns![1], final_item_ids: ['private-missing-final'] }] } })).toThrow(/canonical turn presentation/);
  expect(record.version).toBe(2);
  expect(record.initializeThread().turns).toEqual(completed.turns);
});
