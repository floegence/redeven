import { describe, expect, it } from 'vitest';
import { countIslandRows, flowerIslandTransitions, sameFlowerIslandRows, type FlowerIslandRow } from './flowerIslandOverview';

const row = (id: string, status: FlowerIslandRow['status'], unread = false): FlowerIslandRow => ({ id, title: id, status, unread, queued: false });

describe('header island summary projection', () => {
  it('does not announce historical results, title changes or read receipts', () => {
    const previous = [row('history', 'success')];
    expect(flowerIslandTransitions([], previous)).toEqual([]);
    expect(flowerIslandTransitions(previous, [{ ...previous[0], unread: true, title: 'Renamed' }])).toEqual([]);
  });
  it('notifies the exact changed threads even while other work is running', () => {
    const previous = ['busy', 'decision', 'done'].map(id => row(id, 'running'));
    const next = [previous[0], row('decision', 'waiting_approval'), row('done', 'success', true)];
    expect(flowerIslandTransitions(previous, next)).toEqual(next.slice(1));
    expect(flowerIslandTransitions(next, next)).toEqual([]);
    expect(countIslandRows(next)).toEqual({ running: 1, waiting: 1, unread: 1, known: true });
  });
  it('counts actual run status independently of queued turns and viewer receipts', () => {
    const rows = [row('run', 'running'), row('reply', 'waiting_user', true), row('approve', 'waiting_approval'), row('queued', 'idle')]
      .map(thread => ({ ...thread, queued: true }));
    expect(countIslandRows(rows)).toEqual({ running: 1, waiting: 2, unread: 1, known: true });
    const finished = rows.map(thread => ({ ...thread, status: 'success' as const, queued: false }));
    expect(flowerIslandTransitions(rows, finished)).toEqual(finished);
    expect(countIslandRows(finished)).toEqual({ running: 0, waiting: 0, unread: 1, known: true });
  });
  it('ignores equal summary replacements but retains personal unread changes', () => {
    expect(sameFlowerIslandRows([row('a', 'running')], [row('a', 'running')])).toBe(true);
    expect(sameFlowerIslandRows([row('a', 'running')], [row('a', 'running', true)])).toBe(false);
  });
});
