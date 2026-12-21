import { describe, expect, it } from 'vitest';
import outputSources from './testdata/outputSourceCurrentViews.json';
import type { FlowerRuntimeCurrentView, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeContext, applyFlowerRuntimeCurrentView } from './runtimeCurrentView';
import { createThreadCache } from './threadCache';
import { buildFlowerTimelineEntries } from './flowerTimelineProjection';

function summary(): FlowerThreadSnapshot {
  return {
    thread_id: 'stable-thread', title: 'Stable thread', title_status: 'ready', title_generation: 1,
    model_id: 'fake/model', working_dir: '/', settings_revision: 1,
    created_at_ms: 1, updated_at_ms: 2, status: 'idle', source_label: 'Test', target_labels: [], messages: [],
    read_status: { is_unread: false, snapshot: { activity_revision: 1 }, read_state: { last_seen_activity_revision: 1 } },
  };
}

function current(version: number): FlowerRuntimeCurrentView {
  return {
    thread_id: 'stable-thread', view_version: version, activity: 'active', turn_id: 'turn', run_id: 'run',
    run_progress: { phase: 'streaming' },
    items: [
      { id: 'history', turn_id: 'older-turn', run_id: 'older-run', ordinal: 1, kind: 'assistant', text: 'Stable history' },
      { id: 'tail', turn_id: 'turn', run_id: 'run', ordinal: 2, kind: 'assistant', live: true, text: `Tail ${version}` },
    ],
    queue: ['first', 'second'].map((id) => ({ id, request_key: id, created_at: '2026-09-09T00:00:00Z', input: { text: id } })),
  };
}

describe('current view presentation stability', () => {
  it('shares context-only values and preserves runtime detail through explicit clearing', () => {
    const first = applyFlowerRuntimeCurrentView(summary(), current(4), { context_compactions: [], timeline_decorations: [] });
    expect(applyFlowerRuntimeContext(first, {})).toBe(first);
    expect(applyFlowerRuntimeContext(first, { context_compactions: [], timeline_decorations: [] })).toBe(first);
    const changed = applyFlowerRuntimeContext(first, { model_context: null, context_usage: null });
    expect(changed.model_context).toBeNull();
    expect(changed.context_usage).toBeNull();
    expect(changed.messages).toBe(first.messages);
    expect(changed.run_progress).toBe(first.run_progress);
    expect(applyFlowerRuntimeContext(changed, {})).toBe(changed);
  });
  it.each([false, true])('retains complete equal context arrays (nonempty: %s) and applies real clearing', nonempty => {
    const decoration = { decoration_id: 'compaction', kind: 'context_compaction' as const, ordinal: 1,
      anchor: { target_kind: 'message' as const, message_id: 'history', edge: 'after' as const },
      compaction: { operation_id: 'compaction', turn_id: 'older-turn', canonical_ordinal: 1,
        phase: 'complete' as const, status: 'compacted' as const, updated_at_ms: 1 } };
    const context = { model_context: null, context_usage: null,
      context_compactions: nonempty ? [decoration.compaction] : [], timeline_decorations: nonempty ? [decoration] : [] };
    let thread = applyFlowerRuntimeCurrentView(summary(), current(1), context);
    const original = thread;
    const entries = buildFlowerTimelineEntries(thread);
    for (let version = 2; version <= 301; version++) {
      thread = applyFlowerRuntimeCurrentView(thread, current(version), structuredClone(context));
      expect(thread.timeline_decorations).toBe(original.timeline_decorations);
      expect(thread.context_compactions).toBe(original.context_compactions);
      expect(thread.messages[0]).toBe(original.messages[0]);
      expect(buildFlowerTimelineEntries(thread)[0]).toBe(entries[0]);
    }
    const changed = applyFlowerRuntimeCurrentView(thread, current(302), { timeline_decorations: [{ ...decoration, compaction: { ...decoration.compaction, reason: 'Changed' } }] });
    expect(changed.timeline_decorations?.[0]?.compaction.reason).toBe('Changed');
    expect(applyFlowerRuntimeCurrentView(changed, current(303)).timeline_decorations).toBe(changed.timeline_decorations);
    const cleared = applyFlowerRuntimeCurrentView(changed, current(304), { timeline_decorations: [], context_compactions: [], model_context: null, context_usage: null });
    expect(cleared.timeline_decorations).toEqual([]);
    expect(cleared.context_compactions).toEqual([]);
    expect(cleared.model_context).toBeNull();
    expect(buildFlowerTimelineEntries(cleared).some(entry => entry.key.startsWith('timeline-decoration:'))).toBe(false);
  });
  it('uses the validated timeline after cache acceptance without deriving it again', () => {
    let cache = createThreadCache();
    for (let version = 1; version <= 3; version += 1) {
      const projected = applyFlowerRuntimeCurrentView(cache.views.get('stable-thread')?.thread ?? summary(), current(version));
      const validated = buildFlowerTimelineEntries(projected);
      cache = cache.receiveView({ thread: projected, version }).cache;
      expect(buildFlowerTimelineEntries(cache.views.get('stable-thread')!.thread)).toBe(validated);
    }
  });
  it('retains history and queue data through 300 unrelated text updates', () => {
    let thread = applyFlowerRuntimeCurrentView(summary(), current(1));
    const history = thread.messages[0];
    const queued = thread.queued_turns;
    const firstEntries = buildFlowerTimelineEntries(thread);
    for (let version = 2; version <= 301; version += 1) {
      thread = applyFlowerRuntimeCurrentView(thread, current(version));
      expect(thread.messages[0]).toBe(history);
      expect(thread.queued_turns).toBe(queued);
      expect(buildFlowerTimelineEntries(thread)[0]).toBe(firstEntries[0]);
      expect(thread.messages[1]?.content).toBe(`Tail ${version}`);
    }
  });

  it('retains queue members across reordering and applies real content changes', () => {
    const first = applyFlowerRuntimeCurrentView(summary(), current(1));
    const next = current(2);
    const reordered = applyFlowerRuntimeCurrentView(first, { ...next, queue: [...next.queue!].reverse() });
    expect(reordered.queued_turns?.[0]).toBe(first.queued_turns?.[1]);
    expect(reordered.queued_turns?.[1]).toBe(first.queued_turns?.[0]);
    const changed = applyFlowerRuntimeCurrentView(reordered, {
      ...current(3), queue: [{ ...next.queue![1]!, input: { text: 'Changed' } }],
    });
    expect(changed.queued_turns).toHaveLength(1);
    expect(changed.queued_turns?.[0]?.prompt).toBe('Changed');
    expect(changed.queued_turns?.[0]).not.toBe(reordered.queued_turns?.[0]);
  });

  it('does not replace a cached detail for unrelated summary updates or selection', () => {
    const thread = applyFlowerRuntimeCurrentView(summary(), current(1));
    let cache = createThreadCache().receiveView({ thread, version: 1 }).cache.select(thread.thread_id);
    const original = cache.views.get(thread.thread_id);
    cache = cache.replaceSummary({ ...summary(), thread_id: 'other' });
    expect(cache.views.get(thread.thread_id)).toBe(original);
    cache = cache.select('other');
    expect(cache.views.get(thread.thread_id)).toBe(original);
  });

  it('retains unresolved interactions but does not suppress a changed question or approval', () => {
    const initial = { ...current(1), interactions: [
      { id: 'approval', turn_id: 'turn', run_id: 'run', kind: 'approval' as const, approval: { label: 'Inspect', tool_name: 'file_read', tool_call_id: 'call' } },
      { id: 'input', turn_id: 'turn', run_id: 'run', kind: 'input' as const, input: { summary: 'Choose', questions: [{ id: 'color', prompt: 'Color?', kind: 'select', options: ['Blue', 'Green'] }] } },
    ] };
    const first = applyFlowerRuntimeCurrentView(summary(), initial);
    const second = applyFlowerRuntimeCurrentView(first, structuredClone({ ...initial, view_version: 2 }));
    expect(second.approval_actions).toBe(first.approval_actions);
    expect(second.input_request).toBe(first.input_request);
    const changed = structuredClone({ ...initial, view_version: 3 });
    changed.interactions[0]!.approval!.label = 'Inspect another file';
    changed.interactions[1]!.input!.questions[0]!.prompt = 'Favorite color?';
    const third = applyFlowerRuntimeCurrentView(second, changed);
    expect(third.approval_actions?.[0]?.summary?.label).toBe('Inspect another file');
    expect(third.input_request?.questions[0]?.question).toBe('Favorite color?');
  });
});

// Generated by the real Go DeepSeek -> DTO -> released runtime -> public view
// chain. Equal or growing text never supplies presentation identity.
it('preserves published correction sources through tools and canonical completion', () => {
  let previous = { ...summary(), thread_id: 'source-thread' };
  const ids = new Map<string, string>();
  for (const view of outputSources as unknown as FlowerRuntimeCurrentView[]) {
    previous = applyFlowerRuntimeCurrentView(previous, view);
    expect(previous.messages.map(message => message.id)).toEqual(view.items!.map(item => item.id));
    for (const item of view.items!) {
      const message = previous.messages.find(message => message.id === item.id)!;
      expect(message).toBeDefined();
      if (item.kind === 'thinking') {
        const key = String(item.ordinal);
        if (item.canonical_ordinal) {
          expect(item.text).toBeUndefined();
          expect(ids.get(key)).toBe(item.id);
        } else {
          expect(item.text).toBeTruthy();
          expect(ids.get(key) ?? item.id).toBe(item.id);
          ids.set(key, item.id);
        }
      }
    }
  }
  expect(previous.messages.map(message => message.id)).toEqual(['source-1', 'source-2', 'source-3', 'source-4', 'source-5', 'source-6', 'source-7', 'source-8']);
  expect(ids.size).toBe(4);
});
