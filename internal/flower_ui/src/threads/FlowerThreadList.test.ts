import { describe, expect, it, vi } from 'vitest';

import type { FlowerThreadListItem, FlowerThreadReadStatus } from '../contracts/flowerSurfaceContracts';
import { filterFlowerThreadItems, flowerThreadIndicator, groupFlowerThreadItems, groupFlowerThreadsByDirectory, moveFlowerDirectory } from './threadListModel';
import { canForkThreadItem, canPinThreadItem, canRenameThreadItem } from './threadListActions';

function readStatus(isUnread = false): FlowerThreadReadStatus {
  return {
    is_unread: isUnread,
    snapshot: { activity_revision: isUnread ? 2 : 1 },
    read_state: { last_seen_activity_revision: 1 },
  };
}

function thread(overrides: Partial<FlowerThreadListItem> = {}): FlowerThreadListItem {
  return {
    thread_id: 'thread-1',
    title: 'Thread',
    model_id: 'default/model',
    working_dir: '/state/task-files/thread/scratch',
    project_dir: '/workspace/redeven',
    pinned: false,
    created_at_ms: Date.now(),
    updated_at_ms: Date.now(),
    preview: '',
    status: 'idle',
    source_label: 'this host',
    target_labels: [],
    read_status: readStatus(false),
    ...overrides,
    title_status: overrides.title_status ?? 'ready',
  };
}

describe('groupFlowerThreadItems', () => {
  it('returns a reawakened historical conversation to today and its directory front', () => {
    const now = Date.now();
    const old = thread({ thread_id: 'awakened', created_at_ms: 1, interaction_at_ms: now });
    const newer = thread({ thread_id: 'recent', created_at_ms: now - 1000 });
    expect(groupFlowerThreadItems([newer, old])[0]).toMatchObject({ group: 'today', threads: [old, newer] });
    expect(groupFlowerThreadsByDirectory([newer, old], [])[0].threads).toEqual([old, newer]);
  });
	it('omits legacy empty-title summaries instead of rendering an untitled row', () => {
		expect(filterFlowerThreadItems([thread({ thread_id: 'legacy-empty', title: '' })], '')).toEqual([]);
	});

  it('orders pinned conversations by persisted rank regardless of pin time', () => {
    vi.setSystemTime(new Date('2026-06-12T10:00:00Z'));
    const groups = groupFlowerThreadItems([
      thread({ thread_id: 'regular', created_at_ms: Date.now() }),
      thread({ thread_id: 'pinned-old', pinned: true, pinned_at_ms: 200, pin_rank: 1, created_at_ms: 1000 }),
      thread({ thread_id: 'pinned-new', pinned: true, pinned_at_ms: 100, pin_rank: 2, created_at_ms: 900 }),
    ]);

    expect(groups[0]).toMatchObject({
      kind: 'pinned',
      threads: [
        { thread_id: 'pinned-new' },
        { thread_id: 'pinned-old' },
      ],
    });
    expect(groups[1]).toMatchObject({
      kind: 'time',
      group: 'today',
      threads: [{ thread_id: 'regular' }],
    });
    vi.useRealTimers();
  });
});

describe('directory grouping', () => {
  it('uses full paths, excludes global pins, and respects the saved directory order', () => {
    const groups = groupFlowerThreadsByDirectory([
      thread({ thread_id: 'a', project_dir: '/one/project', created_at_ms: 30 }),
      thread({ thread_id: 'b', project_dir: '/two/project', created_at_ms: 20 }),
      thread({ thread_id: 'c', project_dir: '/one/project', pinned: true, pin_rank: 1, created_at_ms: 10 }),
      thread({ thread_id: 'd', project_dir: '', created_at_ms: 5 }),
    ], ['/two/project', '/missing']);
    expect(groups.map(group => group.path)).toEqual(['/two/project', '/one/project', '']);
    expect(groups[1].threads.map(item => item.thread_id)).toEqual(['a']);
    expect(moveFlowerDirectory(groups.map(group => group.path), '/two/project', '/one/project', 'after')).toEqual(['/one/project', '/two/project', '']);
  });

  it('aggregates only unpinned running summaries, including threads beyond the visible batch', () => {
    const groups = groupFlowerThreadsByDirectory([
      ...Array.from({ length: 100 }, (_, i) => thread({ thread_id: `idle-${i}`, project_dir: '/one' })),
      thread({ thread_id: 'running', project_dir: '/one', status: 'running' }),
      thread({ thread_id: 'pin', project_dir: '/one', pinned: true, status: 'running' }),
      thread({ thread_id: 'only-pin', project_dir: '/two', pinned: true, status: 'running' }),
    ], []);
    expect(groups.find(group => group.path === '/one')).toMatchObject({ runningCount: 1 });
    expect(groups.find(group => group.path === '/two')).toMatchObject({ runningCount: 0, threads: [] });
  });

  it('matches complete working directory paths', () => {
    expect(filterFlowerThreadItems([thread({ project_dir: '/one/project' }), thread({ thread_id: 'other', project_dir: '/two/project' })], '/two').map(item => item.thread_id)).toEqual(['other']);
  });
});

describe('FlowerThreadList item actions', () => {
  it('keeps fork unavailable for active or read-only threads', () => {
    expect(canForkThreadItem(thread({ thread_id: 'running-1', status: 'running' }))).toBe(false);
    expect(canForkThreadItem(thread({ thread_id: 'approval-1', status: 'waiting_approval' }))).toBe(false);
    expect(canForkThreadItem(thread({ thread_id: 'input-1', status: 'waiting_user' }))).toBe(false);
    expect(canForkThreadItem(thread({ thread_id: 'readonly-1', status: 'read_only' }))).toBe(false);
  });

  it('keeps normal idle threads eligible for direct sidebar actions', () => {
    const regular = thread({ thread_id: 'regular-1', status: 'idle' });

    expect(canForkThreadItem(regular)).toBe(true);
    expect(canRenameThreadItem(regular)).toBe(true);
    expect(canPinThreadItem(regular)).toBe(true);
  });
});

describe('flowerThreadIndicator', () => {
  it('shows wave for every running thread regardless of selection or unread state', () => {
    expect(flowerThreadIndicator(thread({ status: 'running' })).visual).toBe('wave');
    expect(flowerThreadIndicator(thread({ status: 'running', read_status: readStatus(true) }))).toMatchObject({
      visual: 'wave',
      attention: 'none',
      actionRequired: false,
    });
  });

  it('shows unread only from the shared read projection for finished or stopped threads', () => {
    for (const status of ['success', 'failed', 'canceled'] as const) {
      expect(flowerThreadIndicator(thread({ status, read_status: readStatus(true) }))).toMatchObject({
        visual: 'dot',
        attention: 'unread',
        actionRequired: false,
      });
      expect(flowerThreadIndicator(thread({ status, read_status: readStatus(false) }))).toMatchObject({
        visual: 'none',
        attention: 'none',
        actionRequired: false,
      });
    }
  });

  it('keeps unread title text tied to the unread dot predicate', () => {
    expect(flowerThreadIndicator(thread({ status: 'success', read_status: readStatus(true) })).title).toContain('Unread');
    expect(flowerThreadIndicator(thread({ status: 'success', read_status: readStatus(false) })).title).not.toContain('Unread');
    expect(flowerThreadIndicator(thread({ status: 'waiting_user', read_status: readStatus(true) })).title).not.toContain('Unread');
    expect(flowerThreadIndicator(thread({ status: 'idle', read_status: readStatus(true) })).title).not.toContain('Unread');
  });

  it('does not reuse unread dots for idle or read-only thread states', () => {
    for (const status of ['idle', 'read_only'] as const) {
      expect(flowerThreadIndicator(thread({ status, read_status: readStatus(true) }))).toMatchObject({
        visual: 'none',
        attention: 'none',
        actionRequired: false,
      });
    }
  });

  it('keeps waiting prompts actionable without using unread attention', () => {
    for (const status of ['waiting_user', 'waiting_approval'] as const) {
      expect(flowerThreadIndicator(thread({ status, read_status: readStatus(false) }))).toMatchObject({
        visual: 'none',
        attention: 'none',
        actionRequired: true,
      });
      expect(flowerThreadIndicator(thread({ status, read_status: readStatus(true) }))).toMatchObject({
        visual: 'none',
        attention: 'none',
        actionRequired: true,
      });
    }
  });
});

describe('filterFlowerThreadItems', () => {
  // filterFlowerThreadItems returns the same array reference when there is
  // no search query. This is important for the sidebar data pipeline:
  // Solid's <For> uses reference identity to skip DOM reconciliation,
  // so preserving the input array reference prevents unnecessary re-renders.

  it('returns the same array reference when query is empty', () => {
    const items = [
      thread({ thread_id: 'a', status: 'running' }),
      thread({ thread_id: 'b', status: 'success' }),
    ];
    const result = filterFlowerThreadItems(items, '');
    expect(result).toBe(items);
  });

  it('returns a new array when a search query is active', () => {
    const items = [
      thread({ thread_id: 'a', title: 'Alpha' }),
      thread({ thread_id: 'b', title: 'Beta' }),
    ];
    const result = filterFlowerThreadItems(items, 'alpha');
    expect(result).not.toBe(items);
    expect(result).toHaveLength(1);
    expect(result[0].thread_id).toBe('a');
  });
});

it('groups thread-owned working directories by their explicit project', () => {
  const groups = groupFlowerThreadsByDirectory([
    thread({ thread_id: 'a', working_dir: '/state/task-files/a/scratch', project_dir: '/project' }),
    thread({ thread_id: 'b', working_dir: '/state/task-files/b/scratch', project_dir: '/project' }),
    thread({ thread_id: 'c', working_dir: '/state/task-files/c/scratch', project_dir: '' }),
  ], []);
  expect(groups.find(group => group.path === '/project')?.threads.map(item => item.thread_id)).toEqual(['a', 'b']);
  expect(groups.find(group => group.path === '')?.threads.map(item => item.thread_id)).toEqual(['c']);
});
