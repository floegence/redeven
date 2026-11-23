import { describe, expect, it } from 'vitest';
import { flowerIslandTransitions, islandRowActive, sameFlowerIslandRows, type FlowerIslandRow } from './flowerIslandOverview';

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
    expect(next.filter(islandRowActive)).toHaveLength(2);
  });
  it('ignores equal summary replacements but retains personal unread changes', () => {
    expect(sameFlowerIslandRows([row('a', 'running')], [row('a', 'running')])).toBe(true);
    expect(sameFlowerIslandRows([row('a', 'running')], [row('a', 'running', true)])).toBe(false);
  });
});
