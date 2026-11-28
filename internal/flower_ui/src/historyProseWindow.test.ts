import { describe, expect, it, vi } from 'vitest';
import { historyProseWindow } from './historyProseWindow';

describe('history prose admission', () => {
  const rows = ['first-answer', 'question', 'second-answer', 'tail'].map(key => ({ key }));
  it.each([false, true])('admits complete neighbors from the reading edge, including on cold open (%s)', cold => {
    const missing = new Set(['first-answer', 'second-answer']);
    const pending = (entry: typeof rows[number]) => missing.has(entry.key) ? entry.key : undefined;
    const held = historyProseWindow('thread', rows, { thread: cold ? undefined : 'thread', entries: cold ? [] : rows.slice(-1) }, pending);
    expect(held.entries).toEqual(rows.slice(-1));
    expect(held.before).toBe('second-answer');
    missing.delete('second-answer');
    const more = historyProseWindow('thread', rows, held, pending);
    expect(more.entries).toEqual(rows.slice(1));
    expect(more.before).toBe('first-answer');
    missing.clear();
    expect(historyProseWindow('thread', rows, more, pending).entries).toBe(rows);
  });
  it('keeps retained readers when either end is evicted and never gates a different thread on the old interval', () => {
    const previous = { thread: 'thread', entries: rows.slice(0, 3) };
    const pending = vi.fn((entry: typeof rows[number]) => entry.key);
    const next = historyProseWindow('thread', rows.slice(1), previous, pending);
    expect(next.entries).toEqual(rows.slice(1, 3));
    expect(next.after).toBe('tail');
    expect(pending).toHaveBeenCalledTimes(1);
    expect(historyProseWindow('other', rows, next, pending).entries).toEqual(rows.slice(-1));
    expect(historyProseWindow('thread', [], next, pending).entries).toEqual([]);
  });
});
