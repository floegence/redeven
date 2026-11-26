import { describe, expect, it } from 'vitest';
import { countIslandRows, flowerIslandTransitions, projectIslandPreview, sameFlowerIslandRows, type FlowerIslandRow } from './flowerIslandOverview';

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
  it('counts each conversation only once as its run and receipt change', () => {
    const counts = (status: FlowerIslandRow['status'], unread: boolean) => countIslandRows([row('conversation', status, unread)]);
    const running = { running: 1, waiting: 0, unread: 0, known: true };
    const waiting = { running: 0, waiting: 1, unread: 0, known: true };
    expect(counts('running', true)).toEqual(running);
    expect(counts('waiting_user', true)).toEqual(waiting);
    expect(counts('waiting_approval', true)).toEqual(waiting);
    expect(counts('success', true)).toEqual({ running: 0, waiting: 0, unread: 1, known: true });
    expect(counts('success', false)).toEqual({ running: 0, waiting: 0, unread: 0, known: true });
    expect(flowerIslandTransitions([row('conversation', 'idle', true)], [row('conversation', 'success', true)])).toEqual([]);
  });
  it('keeps queued turns out of the active categories', () => {
    const rows = [row('run', 'running'), row('reply', 'waiting_user', true), row('approve', 'waiting_approval'), row('queued', 'idle')]
      .map(thread => ({ ...thread, queued: true }));
    expect(countIslandRows(rows)).toEqual({ running: 1, waiting: 2, unread: 0, known: true });
    const finished = rows.map(thread => ({ ...thread, status: 'success' as const, queued: false }));
    expect(flowerIslandTransitions(rows, finished)).toEqual(finished);
    expect(countIslandRows(finished)).toEqual({ running: 0, waiting: 0, unread: 1, known: true });
  });
  it('ignores equal summary replacements but retains personal unread changes', () => {
    expect(sameFlowerIslandRows([row('a', 'running')], [row('a', 'running')])).toBe(true);
    expect(sameFlowerIslandRows([row('a', 'running')], [row('a', 'running', true)])).toBe(false);
  });
  it('offers only unread outcomes when there is no current work', () => {
    const queued = { ...row('queued', 'success', true), queued: true };
    const finished = [row('failed', 'failed', true), row('done', 'success', true), row('stopped', 'canceled', true), row('fourth', 'success', true)];
    const inactive = [queued, row('idle', 'idle', true), row('read', 'success')];
    expect(projectIslandPreview(inactive)).toEqual({ rows: [], unreadResults: 0 });
    expect(projectIslandPreview([...inactive, ...finished])).toEqual({ rows: finished, unreadResults: 4 });
    const running = row('new', 'running');
    expect(projectIslandPreview([...finished, running])).toEqual({ rows: [running], unreadResults: 0 });
  });
  it('keeps every current conversation in priority order beyond the preview viewport', () => {
    const running = ['a', 'b', 'c', 'd'].map(id => row(id, 'running'));
    const waiting = ['e', 'f', 'g', 'h'].map(id => row(id, 'waiting_user'));
    expect(projectIslandPreview(running).rows).toEqual(running);
    expect(projectIslandPreview([running[0], ...waiting, row('done', 'success', true), ...running.slice(1)])).toEqual({
      rows: [...waiting, ...running], unreadResults: 0,
    });
  });
});
