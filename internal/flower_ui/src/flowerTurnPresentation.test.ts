import { describe, expect, it, vi } from 'vitest';
import { projectFlowerHistorySections, projectFlowerTurnProcess, flowerDurationParts } from './flowerTurnPresentation';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import type { FlowerActivityItem, FlowerRuntimeTurn, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import { parentProcessEvents } from './flowerParentEventProcess.testFixture';

type MessageEntry = Extract<FlowerTimelineEntry, { type: 'message' }>;
const entry = (id: string, role: 'user' | 'assistant' = 'assistant'): MessageEntry => ({
  type: 'message', key: id,
  message: { id, role, turn_id: 'turn', run_id: 'run', content: id, status: 'complete', created_at_ms: 1 }, blocks: [],
});
const turn = (changes: Partial<FlowerRuntimeTurn> = {}): FlowerRuntimeTurn => ({
  turn_id: 'turn', run_id: 'run', started_at: '2026-10-11T12:00:00Z', ended_at: '2026-10-11T12:02:18Z',
  outcome: 'completed', elapsed_ms: 138000, waiting_ms: 0, work_duration_ms: 138000,
  intermediate_item_ids: ['progress'], final_item_ids: ['final-a', 'final-b'], final_boundary_complete: true, ...changes,
});
const entries = [entry('user', 'user'), entry('progress'), entry('final-a'), entry('final-b')];
const thinking: MessageEntry = {
  ...entry('thinking'), blocks: [{ type: 'content', key: 'thinking:0', block_index: 0, block_type: 'thinking', content: 'Inspecting evidence.' }],
};
const toolEntry = (id: string, status: FlowerActivityItem['status'] = 'success'): MessageEntry => ({
  ...entry(id), blocks: [{ type: 'activity', key: `${id}:0`, block_index: 0,
    block: { type: 'activity-timeline', schema_version: 1, thread_id: 'thread', turn_id: 'turn', run_id: 'run',
      summary: { status, severity: status === 'error' ? 'error' : 'quiet', needs_attention: status === 'error', total_items: 1, counts: { [status]: 1 } },
      items: [{ item_id: id, tool_id: id, tool_name: 'terminal_exec', kind: 'tool', status,
        severity: status === 'error' ? 'error' : 'quiet', needs_attention: status === 'error', requires_approval: false }],
    },
  }],
});
const inputResponse = (): MessageEntry => ({
  ...entry('answer', 'user'), blocks: [{ type: 'input_response', key: 'answer:0', block_index: 0,
    block: { type: 'input-response', questions: [{ question_id: 'retry', question: 'Retry the hook?', answer: 'Yes' }] },
  }],
});
const withRun = (value: MessageEntry, runID: string): MessageEntry => ({
  ...value,
  message: { ...value.message, run_id: runID },
  blocks: value.blocks.map((block) => block.type === 'activity'
    ? { ...block, block: { ...block.block, run_id: runID } }
    : block),
});

describe('canonical turn process presentation', () => {
  it('retains the process prefix when only a tail message gains turn membership', () => {
    let reads = 0;
    const rows = Array.from({ length: 641 }, (_, index) => {
      const source = entry(`prose-${index}`);
      return { ...source, get key() { reads++; return source.key; } };
    });
    const firstTurn = turn({ intermediate_item_ids: ['prose-0'], final_item_ids: [] });
    const first = projectFlowerTurnProcess(rows, [firstTurn], ['turn']);
    reads = 0;
    const extended = { ...firstTurn, intermediate_item_ids: ['prose-0', 'prose-640'] };
    const next = projectFlowerTurnProcess(rows, [extended], ['turn'], first);
    expect(next.groups.get('turn')?.processKeys).toEqual(['prose-0', 'prose-640']);
    expect(reads).toBeLessThan(64);
    const corrected = { ...extended, intermediate_item_ids: ['prose-1', 'prose-640'] };
    expect(projectFlowerTurnProcess(rows, [corrected], ['turn'], next).groups.get('turn')?.processKeys).toEqual(['prose-1', 'prose-640']);
    expect(first.groups.get('turn')?.processKeys).toEqual(['prose-0']);
  });

  it('does not reclassify stable history on tail edits and observes revised facts inside the prefix', () => {
    let keyReads = 0, proseLive = false;
    const rows = Array.from({ length: 640 }, (_, index) => {
      const source = index === 4 ? entry('prose') : toolEntry(`tool-${index}`);
      const message = index === 4 ? { ...source.message, get live() { return proseLive; } } : source.message;
      return { ...source, message, get key() { keyReads++; return source.key; } };
    });
    const facts = [turn({ intermediate_item_ids: ['prose'], final_item_ids: [] })];
    const first = projectFlowerTurnProcess(rows, facts, ['turn']);
    keyReads = 0;
    const changed = [...rows.slice(0, -1), toolEntry('tool-639', 'error'), entry('arrived')];
    const next = projectFlowerTurnProcess(changed, facts, ['turn'], first);
    expect(keyReads).toBeLessThan(256);
    expect(next.groups.get('turn')).toMatchObject({ toolCallCount: 639, failedCallCount: 1 });
    expect(first.rows.get('tool-639')?.failedCallCount).toBe(0);
    expect(first.rows.has('arrived')).toBe(false);
    const lookups = vi.spyOn(next.rows, 'get');
    expect(projectFlowerTurnProcess([...changed.slice(0, -1), entry('arrived')], facts, ['turn'], next)).toBe(next);
    expect(lookups.mock.calls.length).toBeLessThan(65);
    lookups.mockRestore();
    proseLive = true;
    const live = projectFlowerTurnProcess(changed, facts, ['turn'], next);
    expect(live.groups.get('turn')?.processMembers.has('prose')).toBe(false);
    expect(next.groups.get('turn')?.processMembers.has('prose')).toBe(true);
    const revised = [turn({ intermediate_item_ids: [], final_item_ids: ['tool-1'] })];
    const reclassified = projectFlowerTurnProcess(changed, revised, ['turn'], live);
    expect(reclassified.groups.get('turn')?.processMembers.has('tool-1')).toBe(false);
    const swapped = [changed[2], changed[1], changed[0], ...changed.slice(3)];
    const reordered = projectFlowerTurnProcess(swapped, revised, ['turn'], reclassified);
    expect(reordered.groups.get('turn')?.summaryKey).toBe('tool-2');
    const coverage = { hasBefore: true, hasAfter: false, readingBreaks: new Set(['tool-5']) };
    const gapped = projectFlowerTurnProcess(swapped, revised, ['turn'], reordered, coverage);
    expect(gapped).toEqual(projectFlowerTurnProcess(swapped, revised, ['turn'], undefined, coverage));
    expect(gapped.groups.get('turn')).toMatchObject({ toolCallCount: 638, countsComplete: false });
  });

  it('classifies immutable retained row structure only once during active-turn growth', () => {
    let reads = 0;
    const rows = Array.from({ length: 600 }, (_, index) => {
      const source = toolEntry('tool-' + index);
      return { ...source, get blocks() { reads++; return source.blocks; } };
    });
    const facts = [turn({ intermediate_item_ids: [], final_item_ids: [], outcome: undefined, ended_at: undefined })];
    const before = projectFlowerTurnProcess(rows, facts, ['turn']);
    reads = 0;
    const priorLookup = vi.spyOn(before.rows, 'get');
    const after = projectFlowerTurnProcess([...rows, toolEntry('arrived', 'error')], facts, ['turn'], before);
    expect(reads).toBe(0);
    expect(priorLookup).not.toHaveBeenCalled();
    expect(after.groups.get('turn')).toMatchObject({ toolCallCount: 601, failedCallCount: 1, disclosure: 'none' });
  });

  it('counts each immutable activity once while retaining exact replacements and turn ownership', () => {
    let reads = 0;
    const rows = Array.from({ length: 600 }, (_, index) => {
      const value = toolEntry('tool-' + index);
      const block = value.blocks[0];
      if (block.type !== 'activity') throw new Error('Activity fixture required');
      const item = block.block.items[0];
      return { ...value, blocks: [{ ...block, block: { ...block.block, items: [{ ...item,
        get kind() { reads++; return item.kind; },
      }] } }] };
    });
    const facts = [turn({ intermediate_item_ids: [], final_item_ids: [] })];
    const before = projectFlowerTurnProcess(rows, facts);
    expect(before.groups.get('turn')?.toolCallCount).toBe(600);
    reads = 0;
    const arrived = toolEntry('arrived', 'error');
    const after = projectFlowerTurnProcess([...rows, arrived], facts, [], before);
    expect(reads).toBe(0);
    expect(after.groups.get('turn')).toMatchObject({ toolCallCount: 601, failedCallCount: 1 });
    const replacement = toolEntry('tool-0', 'error');
    const changed = projectFlowerTurnProcess([replacement, ...rows.slice(1), arrived], facts, [], after);
    expect(changed.groups.get('turn')).toMatchObject({ toolCallCount: 601, failedCallCount: 2 });
    const moved = { ...replacement, message: { ...replacement.message, turn_id: 'different-turn' } };
    const shifted = projectFlowerTurnProcess([moved, ...rows.slice(1), arrived], facts, [], changed);
    expect(shifted.groups.get('different-turn')).toMatchObject({ toolCallCount: 0, failedCallCount: 0 });
    expect(shifted.groups.get('turn')).toMatchObject({ toolCallCount: 600, failedCallCount: 1 });
  });

  it('visits a retained process document once instead of rebuilding parallel row indexes', () => {
    const rows = Array.from({ length: 600 }, (_, index) => toolEntry('tool-' + index));
    let reads = 0;
    const document = new Proxy(rows, { get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    } });
    const writes = vi.spyOn(Map.prototype, 'set');
    const projected = (() => {
      try {
        const result = projectFlowerTurnProcess(document, [turn({ intermediate_item_ids: [], final_item_ids: [] })]);
        expect(writes.mock.calls.filter(([key]) => typeof key === 'string' && key.startsWith('tool-'))).toHaveLength(rows.length);
        return result;
      } finally { writes.mockRestore(); }
    })();
    expect(projected.groups.get('turn')).toMatchObject({ toolCallCount: 600, disclosure: 'automatic' });
    expect(projected.rows.size).toBe(600);
    expect(reads).toBeLessThanOrEqual(rows.length + 4);
  });

  it('publishes interleaved row owners in document order with the last owner of a repeated key', () => {
    const different = (key: string): MessageEntry => ({ ...entry(key), message: { ...entry(key).message, turn_id: 'other' } });
    const rows = [entry('first'), different('middle'), entry('last'), different('first')];
    const result = projectFlowerTurnProcess(rows);
    expect([...result.rows].map(([key, owner]) => [key, owner.turnID])).toEqual([['first', 'other'], ['middle', 'other'], ['last', 'turn']]);
    expect(projectFlowerTurnProcess(rows, [], [], result)).toBe(result);
  });

  it('reads canonical membership once across growth and reclassifies replaced membership', () => {
    const rows = Array.from({ length: 600 }, (_, index) => entry('part-' + index));
    let reads = 0;
    const members = new Proxy(rows.map(row => row.message.id), { get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    } });
    const original = turn({ intermediate_item_ids: members, final_item_ids: [] });
    const projected = projectFlowerTurnProcess(rows, [original]);
    expect(projected.groups.get('turn')?.processKeys).toEqual(rows.map(row => row.key));
    expect(reads).toBeLessThanOrEqual(rows.length);
    reads = 0;
    const added = [...rows, entry('next')];
    const growing = projectFlowerTurnProcess(added, [{ ...original, final_item_ids: ['next'] }], [], projected);
    expect(reads).toBe(0);
    expect(growing.groups.get('turn')?.processKeys).toEqual(rows.map(row => row.key));
    const settled = projectFlowerTurnProcess(added, [{ ...original, intermediate_item_ids: ['next'], final_item_ids: [rows[0].key] }], [], growing);
    expect(settled.groups.get('turn')?.processKeys).toEqual(['next']);
  });

  it('reuses unchanged turn memberships across arrivals but respects replacement lists', () => {
    const rows = Array.from({ length: 600 }, (_, index) => entry('part-' + index));
    let reads = 0;
    const membership = (ids: string[]) => new Proxy(ids, { get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    } });
    const facts = turn({ intermediate_item_ids: membership(rows.slice(0, -1).map(row => row.key)), final_item_ids: membership([rows.at(-1)!.key]) });
    const before = projectFlowerTurnProcess(rows, [facts]);
    expect(before.groups.get('turn')?.processKeys).toHaveLength(599);
    reads = 0;
    const grown = [...rows, entry('new')];
    const after = projectFlowerTurnProcess(grown, [{ ...facts }], [], before);
    expect(reads).toBe(0);
    expect(after.rows.has('new')).toBe(true);
    const corrected = projectFlowerTurnProcess(grown, [{ ...facts, intermediate_item_ids: ['new', 'part-599'], final_item_ids: ['part-0'] }], [], after);
    expect(corrected.groups.get('turn')?.processKeys).toEqual(['part-599', 'new']);
  });

  it('retains the complete projection through content-only updates', () => {
    const facts = [turn()];
    const first = projectFlowerTurnProcess(entries, facts);
    const changed = entries.map(row => ({ ...row, message: { ...row.message, content: 'Updated text' } }));
    expect(projectFlowerTurnProcess(changed, facts, [], first)).toBe(first);
    const next = projectFlowerTurnProcess([...changed, entry('new')], facts, [], first);
    expect(next).not.toBe(first);
    expect(next.rows.has('new')).toBe(true);
  });

  it('treats goal continuation as business work with the existing disclosure owner', () => {
    expect(projectFlowerTurnProcess(entries, [turn({ kind: 'goal_continuation' })]).groups.get('turn')?.disclosure).toBe('automatic');
    expect(projectFlowerTurnProcess([thinking], [turn({ kind: 'goal_continuation', outcome: 'failed' })]).groups.get('turn')?.disclosure).toBe('none');
  });

  it('preserves historical groups when only the active turn structure changes', () => {
    const previousTurn = turn();
    const first = projectFlowerTurnProcess([thinking, ...entries], [previousTurn]);
    const active = { ...entry('new'), message: { ...entry('new').message, turn_id: 'next', run_id: 'next-run' } };
    const next = projectFlowerTurnProcess([thinking, ...entries, active], [previousTurn, turn({ turn_id: 'next', run_id: 'next-run', outcome: undefined, ended_at: undefined })], ['next'], first);
    expect(next.groups.get('turn')).toBe(first.groups.get('turn'));
    expect(next.rows.get('progress')).toBe(first.rows.get('progress'));
  });
  it.each(['failed', 'cancelled', 'interrupted'] as const)('collapses historical %s work after a newer ordinary turn starts', outcome => {
    const old = turn({ outcome, final_item_ids: [], final_boundary_complete: false });
    const next = turn({ turn_id: 'next', run_id: 'next-run', outcome: undefined, ended_at: undefined });
    expect(projectFlowerTurnProcess([thinking, ...entries], [old, next]).groups.get('turn')?.disclosure).toBe('automatic');
    expect(projectFlowerTurnProcess([thinking, ...entries], [old, turn({ turn_id: 'compact', kind: 'context_compaction' })]).groups.get('turn')?.disclosure).toBe('automatic');
  });
  it.each(['set', 'completed', 'delete'] as const)('folds canonical in-turn Goal %s facts across runs and leaves unowned edits visible', operation => {
    const goal = { goal: { version: 1, text: 'Verify changes', status: 'active' as const, actor: 'model' as const }, actor: 'model' as const, operation, at: '2026-10-18T12:00:00Z' };
    const model: MessageEntry = { ...entry('goal'), message: { ...entry('goal').message, role: 'system', goal } };
    const independent: MessageEntry = { ...model, key: 'independent-goal', message: { ...model.message, id: 'independent-goal', turn_id: undefined, run_id: undefined } };
    const mismatched: MessageEntry = { ...model, key: 'mismatched-goal', message: { ...model.message, id: 'mismatched-goal', run_id: 'other-run' } };
    const projected = projectFlowerTurnProcess([entries[0], model, thinking, independent, mismatched, ...entries.slice(1)], [turn()]);
    expect(projected.groups.get('turn')?.processKeys).toEqual(['goal', 'thinking', 'mismatched-goal', 'progress']);
    expect(projected.rows.has('independent-goal')).toBe(false);
    expect(projected.rows.get('mismatched-goal')?.processKeys).toContain('mismatched-goal');
  });

  const events: FlowerTimelineEntry[] = parentProcessEvents.map((event) => ({ type: 'parent_event', key: 'parent-event:' + event.id, event }));
  it('folds all eleven canonical child dynamics with failed work, including late receipts', () => {
    const projected = projectFlowerTurnProcess([thinking, ...entries, ...events], [turn({ outcome: 'failed', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]);
    const group = projected.groups.get('turn')!;
    expect(group.disclosure).toBe('automatic');
    expect(group.parentEventCount).toBe(11);
    expect(group.processKeys).toEqual(['thinking', ...events.map((event) => event.key)]);
    expect(events.every((event) => projected.rows.get(event.key) === group)).toBe(true);
    expect(group.terminalKey).toBe('final-b');
  });
  it('uses explicit ownership across turns and leaves missing or unknown authority visible', () => {
    const first = events[0] as Extract<FlowerTimelineEntry, { type: 'parent_event' }>;
    const input = [first, { ...first, key: 'next', event: { ...first.event, parent_turn_id: 'next' } },
      { ...first, key: 'unowned', event: { ...first.event, parent_turn_id: undefined } },
      { ...first, key: 'missing', event: { ...first.event, parent_turn_id: 'missing' } }];
    const projected = projectFlowerTurnProcess(input, [turn(), turn({ turn_id: 'next', run_id: 'next-run' })]);
    expect(projected.groups.get('turn')?.processKeys).toEqual([first.key]);
    expect(projected.groups.get('next')?.summaryKey).toBe('next');
    expect(projected.rows.has('unowned')).toBe(false);
    expect(projected.rows.get('missing')?.disclosure).toBe('none');
  });
  it.each(['input_required', 'approval_required'] as const)('keeps admitted unresolved %s visible until explicitly resolved', (kind) => {
    const base = parentProcessEvents[0];
    const pending: FlowerTimelineEntry = { type: 'parent_event', key: 'pending', event: { ...base, kind, interaction_id: 'interaction', admitted: true } };
    const unsafe: FlowerTimelineEntry = { type: 'parent_event', key: 'unsafe', event: { ...base, kind: 'failed', reason_code: 'effect_outcome_unknown', resolved: true } };
    const projected = projectFlowerTurnProcess([thinking, pending, unsafe], [turn()]);
    expect(projected.groups.get('turn')?.processKeys).toEqual(['thinking']);
    expect(projected.groups.get('turn')?.parentEventCount).toBe(0);
    const resolved = { ...pending, event: { ...pending.event, resolved: true } };
    expect(projectFlowerTurnProcess([resolved], [turn()]).groups.get('turn')?.processKeys).toEqual(['pending']);
  });
  it.each([
    ['computer_capture_screenshot', `computer://browser/${'a'.repeat(64)}`, 'automatic'],
    ['computer_capture_screenshot', 'computer://browser/invalid', 'automatic'],
    ['computer_capture_screenshot', undefined, 'automatic'],
    ['computer_observe', `computer://browser/${'a'.repeat(64)}`, 'automatic'],
  ] as const)('collapses successful work including %s with %s', (tool_name, resource_ref, disclosure) => {
    const item: FlowerActivityItem = { item_id: 'capture', tool_id: 'capture', tool_name, kind: 'tool', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
      target_refs: resource_ref ? [{ kind: 'computer_frame', label: 'Saved screenshot', resource_ref }] : [],
    };
    const screenshot: MessageEntry = { ...entry('capture'), blocks: [{ type: 'activity', key: 'capture:0', block_index: 0,
      block: { type: 'activity-timeline', schema_version: 1, items: [item], summary: { status: 'success', severity: 'quiet', needs_attention: false, total_items: 1, counts: { success: 1 } } },
    }] };
    expect(projectFlowerTurnProcess([screenshot, ...entries], [turn()]).groups.get('turn')?.disclosure).toBe(disclosure);
  });
  it('retains the thinking disclosure without wrapping uncertain assistant content', () => {
    const result = projectFlowerTurnProcess([entries[0], thinking, ...entries.slice(1)], [turn({ intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]).groups.get('turn');
    expect(result?.disclosure).toBe('none');
    expect(result?.processKeys).toEqual(['thinking']);
  });
  it.each(['failed', 'cancelled', 'interrupted'] as const)('retains the single thinking disclosure after %s work', (outcome) => {
    const result = projectFlowerTurnProcess([thinking, ...entries], [turn({ outcome, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]).groups.get('turn');
    expect(result?.disclosure).toBe('none');
    expect(result?.processKeys).toEqual(['thinking']);
  });
  it('keeps mixed thinking and answer rows visible when their final boundary is unknown', () => {
    const mixed: MessageEntry = { ...thinking, blocks: [...thinking.blocks, { type: 'content', key: 'answer', block_index: 1, block_type: 'markdown', content: 'The answer.' }] };
    const result = projectFlowerTurnProcess([mixed, ...entries], [turn({ intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]).groups.get('turn');
    expect(result?.disclosure).toBe('none');
    expect(result?.processKeys).toEqual([]);
  });
  it('never offers manual disclosure for active, pending, context-only, or unknown turns', () => {
    expect(projectFlowerTurnProcess([thinking], []).groups.get('turn')?.disclosure).toBe('none');
    expect(projectFlowerTurnProcess([thinking], [turn({ ended_at: undefined, outcome: undefined })]).groups.get('turn')?.disclosure).toBe('none');
    expect(projectFlowerTurnProcess([thinking], [turn({ kind: 'context_compaction' })]).groups.get('turn')?.disclosure).toBe('none');
    expect(projectFlowerTurnProcess([thinking, ...entries], [turn()], ['turn']).groups.get('turn')?.disclosure).toBe('none');
  });
  it('keeps attachments and user messages outside a legacy process', () => {
    const image: MessageEntry = { ...entry('image'), blocks: [...thinking.blocks, { type: 'image', key: 'image:0', block_index: 1, src: '/image.png' }] };
    const answer = entry('answer', 'user');
    const result = projectFlowerTurnProcess([thinking, image, answer, ...entries], [turn({ intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]).groups.get('turn');
    expect(result?.processKeys).toEqual(['thinking']);
    expect(result?.disclosure).toBe('none');
  });
  it('keeps every explicit final segment and user message outside the process', () => {
    const result = projectFlowerTurnProcess(entries, [turn()]);
    expect(result.groups.get('turn')?.processKeys).toEqual(['progress']);
    expect(result.groups.get('turn')?.summaryKey).toBe('user');
    expect(result.groups.get('turn')?.disclosure).toBe('automatic');
  });
  it('reports whole-turn counts only with complete loaded boundaries and no gaps', () => {
    const rows = [entry('user', 'user'), toolEntry('before'), inputResponse(), toolEntry('after')];
    const project = (values: readonly FlowerTimelineEntry[], coverage: Parameters<typeof projectFlowerTurnProcess>[4]) =>
      projectFlowerTurnProcess(values, [turn()], [], undefined, coverage).groups.get('turn');
    expect(project(rows, { hasBefore: true, hasAfter: false })?.countsComplete).toBe(true);
    expect(project(rows.slice(1), { hasBefore: true, hasAfter: false })?.countsComplete).toBe(false);
    expect(project(rows, { hasBefore: false, hasAfter: true })?.countsComplete).toBe(false);
    expect(project(rows, { hasBefore: false, hasAfter: false, readingBreaks: new Set(['after']) })?.countsComplete).toBe(false);
    expect(project(rows, { hasBefore: false, hasAfter: false, missingEvents: [{ after: 1, before: 10 }] })?.countsComplete).toBe(false);
    expect(project(rows, { hasBefore: false, hasAfter: false })?.countsComplete).toBe(true);
    const neighbor = { ...entry('neighbor', 'user'), message: { ...entry('neighbor', 'user').message, turn_id: 'neighbor' } };
    expect(project([neighbor, ...rows.slice(1)], { hasBefore: true, hasAfter: false, readingBreaks: new Set(['before']) })?.countsComplete).toBe(false);
    expect(project([...rows, neighbor], { hasBefore: false, hasAfter: true, readingBreaks: new Set(['neighbor']) })?.countsComplete).toBe(false);
  });
  it('includes answered interactions when manually folding separated work segments', () => {
    const before = [toolEntry('before-one'), toolEntry('before-two')];
    const after = [toolEntry('after-one'), toolEntry('after-two', 'error')];
    const result = projectFlowerTurnProcess([...before, inputResponse(), ...after], [turn({
      outcome: 'interrupted', ended_at: '2026-10-11T12:02:18Z', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false,
    })]).groups.get('turn');
    expect(result).toMatchObject({
      disclosure: 'automatic', interleavedInputs: true, inputResponseCount: 1, toolCallCount: 4, failedCallCount: 1,
      processKeys: [...before, inputResponse(), ...after].map(value => value.key),
    });
  });
  it.each(['completed', 'failed', 'cancelled', 'interrupted'] as const)('folds answered interactions at every process position in a %s turn', outcome => {
    for (const rows of [[inputResponse(), toolEntry('tool')], [toolEntry('tool'), inputResponse()], [inputResponse()]]) {
      const result = projectFlowerTurnProcess([entries[0], ...rows, ...entries.slice(2)], [turn({ outcome })]).groups.get('turn');
      expect(result?.processKeys).toEqual(rows.map(row => row.key));
      expect(result?.disclosure).toBe('automatic');
    }
  });
  it('keeps answered interactions expanded while a turn is active, pending, or unknown', () => {
    const rows = [toolEntry('before'), inputResponse(), toolEntry('after')];
    expect(projectFlowerTurnProcess(rows, [turn({ outcome: undefined, ended_at: undefined })]).groups.get('turn')?.disclosure).toBe('none');
    expect(projectFlowerTurnProcess(rows, [turn()], ['turn']).groups.get('turn')?.disclosure).toBe('none');
    expect(projectFlowerTurnProcess(rows).groups.get('turn')?.disclosure).toBe('none');
  });
  it('does not treat adjacent answered receipts as work surrounding an interaction', () => {
    const next = { ...inputResponse(), key: 'next-answer', message: { ...inputResponse().message, id: 'next-answer' } };
    const responses = [inputResponse(), next];
    for (const rows of [[...responses, toolEntry('tool')], [toolEntry('tool'), ...responses], responses]) {
      const result = projectFlowerTurnProcess(rows, [turn()]).groups.get('turn');
      expect(result?.processKeys).toEqual(rows.map(row => row.key));
      expect(result?.interleavedInputs).toBe(false);
      expect(result?.disclosure).toBe('automatic');
    }
  });
  it('anchors before old-run prose while folding only canonically confirmed work', () => {
    const intro = withRun(entry('intro'), 'run-a');
    const unknown = withRun(entry('unknown'), 'run-a');
    const goal: MessageEntry = { ...entry('goal'), message: { ...entry('goal').message, role: 'system', run_id: 'run-a',
      goal: { actor: 'model', operation: 'set', at: '2026-10-18T12:00:00Z', goal: { version: 1, text: 'Inspect', status: 'active', actor: 'model' } } } };
    const rows = [entry('user', 'user'), unknown, intro, goal, withRun(toolEntry('before'), 'run-a'), inputResponse(), withRun(toolEntry('after'), 'run-b')];
    const result = projectFlowerTurnProcess(rows, [turn({ run_id: 'run-b', intermediate_item_ids: ['intro'] })]).groups.get('turn');
    expect(result?.summaryKey).toBe('user');
    expect(result?.processKeys).toEqual(['intro', 'goal', 'before', 'answer', 'after']);
    expect(result?.interleavedInputs).toBe(true);
  });
  it('moves the header when pagination prepends visible prose without changing process membership', () => {
    const facts = [turn({ intermediate_item_ids: [] })];
    const tail = [toolEntry('tool')];
    const first = projectFlowerTurnProcess(tail, facts, [], undefined, { hasBefore: true, hasAfter: false });
    const next = projectFlowerTurnProcess([entry('user', 'user'), entry('unknown'), ...tail], facts, [], first);
    expect(first.groups.get('turn')?.summaryKey).toBe('tool');
    expect(next.groups.get('turn')?.summaryKey).toBe('user');
    expect(next.groups.get('turn')).not.toBe(first.groups.get('turn'));
  });
  it('allows manual folding and counts work across a continuation run', () => {
    const before = [withRun(toolEntry('before-one'), 'run-a'), withRun(toolEntry('before-two'), 'run-a')];
    const answer = withRun(inputResponse(), 'run-a');
    const after = [withRun(toolEntry('after-one'), 'run-b'), withRun(toolEntry('after-two', 'error'), 'run-b')];
    const result = projectFlowerTurnProcess([...before, answer, ...after], [turn({ run_id: 'run-b', outcome: 'interrupted',
      ended_at: '2026-10-11T12:02:18Z', intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]).groups.get('turn');
    expect(result).toMatchObject({ disclosure: 'automatic', interleavedInputs: true, inputResponseCount: 1, toolCallCount: 4, failedCallCount: 1 });
    expect(result?.processKeys).toContain('answer');
  });
  it('keeps ordinary dialogue outside the process without changing its disclosure', () => {
    const result = projectFlowerTurnProcess([toolEntry('before-one'), toolEntry('before-two'), entry('ordinary-user', 'user'), toolEntry('after-one')], [turn()]).groups.get('turn');
    expect(result?.interleavedInputs).toBe(false);
    expect(result?.disclosure).toBe('automatic');
  });
  it.each(['failed', 'cancelled', 'interrupted'] as const)('keeps %s turns expanded', (outcome) => {
    expect(projectFlowerTurnProcess(entries, [turn({ outcome, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false })]).groups.get('turn')?.disclosure).toBe('none');
  });
  it('uses explicit intermediate references without depending on successful final boundaries', () => {
    for (const outcome of ['completed', 'failed', 'cancelled', 'interrupted'] as const) {
      const group = projectFlowerTurnProcess(entries, [turn({ outcome, final_item_ids: [], final_boundary_complete: false })]).groups.get('turn');
      expect(group?.processKeys).toEqual(['progress']);
      expect(group?.disclosure).toBe('automatic');
    }
    expect(projectFlowerTurnProcess(entries, [turn({ intermediate_item_ids: undefined })]).groups.get('turn')?.processKeys).toEqual([]);
    expect(projectFlowerTurnProcess(entries.slice(0, -1), [turn()]).groups.get('turn')?.processKeys).toEqual(['progress']);
  });
  it('does not create an empty summary or summarize context-only work', () => {
    expect(projectFlowerTurnProcess(entries.filter((e) => e.key !== 'progress'), [turn()]).groups.get('turn')?.disclosure).toBe('none');
    expect(projectFlowerTurnProcess(entries, [turn({ kind: 'context_compaction' })]).groups.get('turn')?.disclosure).toBe('none');
  });
  it('formats no more than two meaningful units with an explicit subsecond state', () => {
    expect(flowerDurationParts(999)).toEqual([]);
    expect(flowerDurationParts(42000)).toEqual([{ unit: 'second', count: 42 }]);
    expect(flowerDurationParts(138000)).toEqual([{ unit: 'minute', count: 2 }, { unit: 'second', count: 18 }]);
    expect(flowerDurationParts(3901000)).toEqual([{ unit: 'hour', count: 1 }, { unit: 'minute', count: 5 }]);
  });
});

it('folds every automatic compaction by its own turn and leaves manual compaction independent', () => {
  const compact = (id: string, turnID: string): FlowerTimelineEntry => ({
    type: 'context_compaction', key: id, decoration: {
      decoration_id: id, kind: 'context_compaction', ordinal: 0,
      anchor: { target_kind: 'message', message_id: 'final-b', edge: 'after' },
      compaction: { operation_id: id, turn_id: turnID, canonical_ordinal: 10, run_id: 'run', phase: 'complete', status: 'compacted', updated_at_ms: 1 },
    },
  });
  const rows = [compact('one', 'turn'), compact('two', 'turn'), compact('three', 'turn'), compact('manual', 'manual')];
  const projected = projectFlowerTurnProcess(rows, [turn(), turn({ turn_id: 'manual', kind: 'context_compaction' })]);
  expect(projected.groups.get('turn')?.processKeys).toEqual(['one', 'two', 'three']);
  expect(projected.groups.get('turn')?.summaryKey).toBe('one');
  expect(projected.groups.get('turn')?.disclosure).toBe('automatic');
  expect(projected.groups.get('manual')?.disclosure).toBe('none');
});

describe('history layout sections', () => {
  const active = { thread_id: 'thread', status: 'running', current_execution: { turn_id: 'turn', run_id: 'run' } } as FlowerThreadSnapshot;
  const row = (index: number): MessageEntry => ({ ...entry('row-' + index), blocks: [{ type: 'content', key: 'text-' + index, block_index: 0, block_type: 'markdown', content: 'Visible prose' }] });

  it('bounds membership reads linearly as one active turn grows', () => {
    const rows = Array.from({ length: 6000 }, (_, i) => row(i));
    let reads = 0;
    for (const value of rows) Object.defineProperty(value.message, 'turn_id', { get() { reads++; return 'turn'; } });
    const sections = projectFlowerHistorySections(rows, active);
    expect(sections).toHaveLength(250);
    expect(sections.every(section => section.entries.length === 24)).toBe(true);
    expect(sections.flatMap(section => section.entries)).toEqual(rows);
    expect(reads).toBeLessThanOrEqual(rows.length * 4);
  });

  it('preserves mounted partitions through growth, prepend and terminal settlement', () => {
    const rows = Array.from({ length: 70 }, (_, i) => row(i));
    const before = projectFlowerHistorySections(rows, active);
    const expanded = [...Array.from({ length: 3 }, (_, i) => ({ ...row(-i - 1), message: { ...row(-i - 1).message, turn_id: 'older' } })), ...rows, row(70)];
    const after = projectFlowerHistorySections(expanded, active, before);
    expect(after[1]).toBe(before[0]);
    expect(after[2]).toBe(before[1]);
    expect(after[3].key).toBe(before[2].key);
    expect(after[3].entries).toEqual([...before[2].entries, expanded.at(-1)]);
    expect(projectFlowerHistorySections(expanded, { ...active, status: 'success' }, after)).toEqual(after);
  });

  it('allocates only the changed history partition while a long active turn grows', () => {
    const rows = Array.from({ length: 2400 }, (_, i) => row(i));
    const before = projectFlowerHistorySections(rows, active);
    const expanded = [...rows, row(2400)];
    const slicing = vi.spyOn(expanded, 'slice');
    try {
      const after = projectFlowerHistorySections(expanded, active, before);
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after.every((section, i) => i === before.length || section === before[i])).toBe(true);
      expect(after.at(-1)?.entries).toEqual([expanded.at(-1)]);
      expect(slicing).toHaveBeenCalledTimes(1);
    } finally { slicing.mockRestore(); }
  });

  it('does not reopen retained sections when the active tail extends or seals a row', () => {
    let keyReads = 0;
    const rows = Array.from({ length: 2400 }, (_, index) => {
      const value = row(index);
      return { ...value, get key() { keyReads++; return value.key; } };
    });
    const before = projectFlowerHistorySections(rows, active);
    keyReads = 0;
    const changed = [...rows.slice(0, -1), row(2399), row(2400)];
    const after = projectFlowerHistorySections(changed, active, before);
    expect(keyReads).toBeLessThan(100);
    expect(after.slice(0, -2).every((section, index) => section === before[index])).toBe(true);
    expect(after.flatMap(section => section.entries)).toEqual(changed);
  });

  it('does not reread immutable section identities on structural updates', () => {
    let reads = 0;
    const rows = Array.from({ length: 2400 }, (_, i) => {
      const value = row(i);
      return { ...value, message: { ...value.message, get turn_id() { reads++; return 'turn'; } } };
    });
    const before = projectFlowerHistorySections(rows, active);
    reads = 0;
    const next = row(2400);
    const after = projectFlowerHistorySections([...rows, next], active, before);
    expect(reads).toBe(0);
    expect(after.flatMap(section => section.entries)).toEqual([...rows, next]);
  });

  it('does not reindex closed partitions when only the active tail grows', () => {
    let keyReads = 0;
    const rows = Array.from({ length: 2400 }, (_, index) => {
      const value = row(index);
      return { ...value, get key() { keyReads++; return value.key; } };
    });
    const before = projectFlowerHistorySections(rows, active);
    keyReads = 0;
    const next = row(rows.length);
    const after = projectFlowerHistorySections([...rows, next], active, before);
    expect(keyReads).toBeLessThan(200);
    expect(after.slice(0, -1).every((section, index) => section === before[index])).toBe(true);
    expect(after.at(-1)?.entries).toEqual([next]);
  });

  it('preserves interleaved turn boundaries', () => {
    const rows = ['a', 'b', 'b', 'a', 'c', 'd', 'c'].map((id, i) => {
      const value = row(i);
      return { ...value, message: { ...value.message, turn_id: id }, blocks: [] };
    });
    const sections = projectFlowerHistorySections(rows, undefined);
    expect(sections.map(section => section.entries.map(entry => entry.key))).toEqual([['row-0', 'row-1', 'row-2', 'row-3'], ['row-4', 'row-5', 'row-6']]);
  });
});

it('excludes structured observation interruptions from turn failure totals', () => {
  const observed = toolEntry('read', 'error');
  const block = observed.blocks[0];
  if (block.type !== 'activity') throw new Error('activity fixture required');
  const interrupted = {...observed, blocks:[{...block,block:{...block.block,items:block.block.items.map(item => ({...item,tool_name:'computer_exec',chips:[{kind:'computer_observation',label:'observation',value:'unavailable'}]}))}}]};
  const result = projectFlowerTurnProcess([entry('user','user'),interrupted,toolEntry('failure','error')], [turn({intermediate_item_ids:['read','failure'],final_item_ids:[]})]);
  expect(result.groups.get('turn')).toMatchObject({toolCallCount:2,failedCallCount:1});
});
