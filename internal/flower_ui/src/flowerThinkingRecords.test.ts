import { describe, expect, it } from 'vitest';
import type { ReadingNode } from './flowerReadingDocument';
import { readingThinkingRecords } from './flowerThinkingRecords';
import { runtimeThinkingTiming } from './thinkingTiming';

const scope = { turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-01T00:00:00Z' };
const tool = (id: string): ReadingNode => ({ ...scope, key: { kind: 'item', id }, tool: { name: 'terminal_exec' } });
const text: ReadingNode = { ...scope, key: { kind: 'item', id: 'text' }, item: { kind: 'assistant', text: 'Answer', canonical_ordinal: 9 } };
const at = (ms: number) => new Date(Date.parse(scope.created_at) + ms).toISOString();
function thought(id: string, start?: number, end?: number): ReadingNode {
  return { ...scope, key: { kind: 'item', id }, item: { kind: 'thinking', canonical_ordinal: 1,
    get text(): string { throw new Error('Private thinking body was accessed'); },
    output_started_at: start === undefined ? undefined : at(start), output_ended_at: end === undefined ? undefined : at(end) } };
}

describe('published thinking records', () => {
  const a = tool('a'), b = tool('b'), first = thought('first', 0, 2400);
  it('coalesces by source and counts only the union of recorded intervals', () => {
    const rows = [first, a, thought('x', 3000, 3500), thought('y', 1000, 2000), thought('z', 1500, 2200),
      thought('y', 1000, 2000), b, thought('last', 3600, 3613), text];
    expect([...readingThinkingRecords(rows, false, false)]).toEqual([
      ['a', { before: { duration: 2400 } }], ['b', { before: { duration: 1700 }, after: { duration: 13 } }],
    ]);
  });
  it('retains ordered detail locators without consulting inline text or duplicating a source', () => {
    const page = { parent: { kind: 'sequence' as const, id: 'group' }, generation: 7 };
    const detail = (id: string, bytes: number, revision: number): ReadingNode => ({ ...thought(id), revision,
      item: { kind: 'thinking', canonical_ordinal: 2, thinking_detail_bytes: bytes,
        get text(): string { throw new Error('Unrequested preview'); } } });
    const rows = [a, detail('x', 7, 3), detail('x', 7, 3), first, detail('bad', -1, 4), detail('z', 11, 5), b];
    expect(readingThinkingRecords(rows, false, false, page).get('b')?.before).toEqual({ sources: [
      { id: 'x', bytes: 7, reading: { ...page, revision: 3 } }, { id: 'z', bytes: 11, reading: { ...page, revision: 5 } },
    ] });
    expect(readingThinkingRecords(rows, false, false).get('b')?.before).toEqual({});
  });
  it('omits only the duration for a missing, invalid or instantaneous interval', () => {
    for (const unknown of [thought('u'), thought('u', 1), thought('u', 3, 3), thought('u', 10, 5)]) {
      expect(readingThinkingRecords([first, unknown, b], false, false).get('b')).toEqual({ before: {} });
    }
    expect(() => runtimeThinkingTiming(thought('u', 10, 5).item!)).toThrow('invalid output timing');
  });
  it('waits for both edges of a span and preserves the confirmed middle across pages', () => {
    const rows = [first, a, thought('mid'), b, thought('last')];
    expect([...readingThinkingRecords(rows, true, true)]).toEqual([['b', { before: {} }]]);
    expect([...readingThinkingRecords(rows, false, false)]).toEqual([
      ['a', { before: { duration: 2400 } }], ['b', { before: {}, after: {} }],
    ]);
  });
  it('does not bridge prose, user input, approvals, different executions or unknown tool previews', () => {
    const sequence: ReadingNode = { ...scope, key: { kind: 'sequence', id: 'preview' }, tool_count: 2 };
    const approval: ReadingNode = { ...text, item: { kind: 'interaction', canonical_ordinal: 2 } };
    for (const barrier of [text, approval, sequence, { ...b, tool: { name: 'user_ask' } }, { ...b, run_id: 'retry' }]) {
      expect(readingThinkingRecords([first, barrier, a], false, false).size).toBe(0);
    }
    expect(readingThinkingRecords([a, text, first, text, b], false, false).size).toBe(0);
  });
});
