import { flowerThreadIsStopping } from '../flowerSurfaceModel';
import { DEFAULT_FLOWER_SURFACE_COPY, type FlowerThreadListCopy, type FlowerThreadTimeGroup } from '../copy';
import type { FlowerThreadListItem, FlowerThreadStatus } from '../contracts/flowerSurfaceContracts';

type TimeGroup = FlowerThreadTimeGroup;

export type FlowerThreadIndicator = Readonly<{
  visual: 'none' | 'wave' | 'dot';
  attention: 'none' | 'unread';
  actionRequired: boolean;
  ariaStatus: string;
  title: string;
}>;

export type FlowerThreadGroup =
  | Readonly<{ kind: 'pinned'; threads: FlowerThreadListItem[] }>
  | Readonly<{ kind: 'time'; group: TimeGroup; threads: FlowerThreadListItem[] }>;

export type FlowerDirectoryGroup = Readonly<{
  path: string;
  threads: FlowerThreadListItem[];
  runningCount: number;
  pendingCount: number;
}>;

export const FLOWER_DIRECTORY_PAGE_SIZE = 6;

export function flowerInteractionTime(thread: Pick<FlowerThreadListItem, 'created_at_ms' | 'interaction_at_ms'>): number {
  return Math.max(thread.created_at_ms, thread.interaction_at_ms ?? 0);
}

function compareRecent(left: FlowerThreadListItem, right: FlowerThreadListItem): number {
  return flowerInteractionTime(right) - flowerInteractionTime(left) || left.thread_id.localeCompare(right.thread_id);
}

export type FlowerFrontRows = ReadonlyMap<string, readonly string[]>;

function orderFront(rows: FlowerThreadListItem[], previous: readonly string[] = []): FlowerThreadListItem[] {
  const front = rows.slice(0, FLOWER_DIRECTORY_PAGE_SIZE);
  const retained = new Map(front.map(item => [item.thread_id, item]));
  const stable = previous.flatMap(id => retained.has(id) ? [retained.get(id)!] : []);
  return [...front.filter(item => !previous.includes(item.thread_id)), ...stable, ...rows.slice(front.length)];
}

export function flowerDirectoryName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

// A thread's private cwd is storage, not a project grouping key.
export function flowerThreadProjectDirectory(thread: FlowerThreadListItem): string {
  return (thread.project_dir ?? '').trim();
}

export function groupFlowerThreadsByDirectory(threads: readonly FlowerThreadListItem[], order: readonly string[], fronts?: FlowerFrontRows): FlowerDirectoryGroup[] {
  const byPath = new Map<string, { path: string; threads: FlowerThreadListItem[]; runningCount: number; pendingCount: number }>();
  const sorted = [...threads].sort((a, b) => b.created_at_ms - a.created_at_ms || a.thread_id.localeCompare(b.thread_id));
  for (const thread of sorted) {
    const path = flowerThreadProjectDirectory(thread);
    let group = byPath.get(path);
    if (!group) { group = { path, threads: [], runningCount: 0, pendingCount: 0 }; byPath.set(path, group); }
    // Pins have one global owner. Keep their workspace available for new chats,
    // but never duplicate their rows or count their visible activity as hidden.
    if (thread.pinned) continue;
    group.threads.push(thread);
    if (thread.status === 'running' || flowerThreadIsStopping(thread)) group.runningCount++;
    if (flowerThreadIndicator(thread).actionRequired) group.pendingCount++;
  }
  const remaining = new Set(byPath.keys());
  const ordered: FlowerDirectoryGroup[] = [];
  for (const path of order) if (remaining.delete(path)) ordered.push(byPath.get(path)!);
  for (const path of remaining) ordered.push(byPath.get(path)!);
  return ordered.map(group => ({ ...group, threads: orderFront(group.threads.sort(compareRecent), fronts?.get(`directory:${group.path}`)) }));
}

export function moveFlowerDirectory(order: readonly string[], path: string, anchor: string, placement: 'before' | 'after'): string[] {
  if (path === anchor || !order.includes(path) || !order.includes(anchor)) return [...order];
  const next = order.filter(value => value !== path);
  next.splice(next.indexOf(anchor) + (placement === 'after' ? 1 : 0), 0, path);
  return next;
}

export function groupFlowerThreadsByDate(threads: readonly FlowerThreadListItem[], now = new Date()): { group: TimeGroup; threads: FlowerThreadListItem[] }[] {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const localStart = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime();
  const yesterdayStart = localStart(1);
  const dayOfWeek = now.getDay();
  const weekStart = localStart(dayOfWeek === 0 ? 6 : dayOfWeek - 1);
  const groups: Record<TimeGroup, FlowerThreadListItem[]> = {
    today: [],
    yesterday: [],
    this_week: [],
    older: [],
  };
  for (const thread of threads) {
    const ts = flowerInteractionTime(thread);
    if (ts >= todayStart) {
      groups.today.push(thread);
    } else if (ts >= yesterdayStart) {
      groups.yesterday.push(thread);
    } else if (ts >= weekStart) {
      groups.this_week.push(thread);
    } else {
      groups.older.push(thread);
    }
  }
  return (['today', 'yesterday', 'this_week', 'older'] as const)
    .filter((group) => groups[group].length > 0)
    .map((group) => ({ group, threads: groups[group] }));
}

export function comparePinnedFlowerThreads(a: Pick<FlowerThreadListItem, 'thread_id' | 'pin_rank' | 'created_at_ms'>, b: Pick<FlowerThreadListItem, 'thread_id' | 'pin_rank' | 'created_at_ms'>): number {
  return (b.pin_rank ?? 0) - (a.pin_rank ?? 0) || b.created_at_ms - a.created_at_ms || a.thread_id.localeCompare(b.thread_id);
}

export function groupFlowerThreadItems(threads: readonly FlowerThreadListItem[], fronts?: FlowerFrontRows, now = new Date()): FlowerThreadGroup[] {
  const pinned = threads
    .filter((thread) => thread.pinned)
    .sort(comparePinnedFlowerThreads);
  const regular = threads
    .filter((thread) => !thread.pinned)
    .sort(compareRecent);
  const out: FlowerThreadGroup[] = [];
  if (pinned.length > 0) {
    out.push({ kind: 'pinned', threads: pinned });
  }
  out.push(...groupFlowerThreadsByDate(regular, now).map(group => ({ kind: 'time' as const, ...group,
    threads: group.group === 'today' ? orderFront(group.threads, fronts?.get(`today:${now.toDateString()}`)) : group.threads })));
  return out;
}

export function filterFlowerThreadItems(threads: readonly FlowerThreadListItem[], query: string): FlowerThreadListItem[] {
	const titled = threads.every((thread) => thread.title.trim() !== '')
		? threads as FlowerThreadListItem[]
		: threads.filter((thread) => thread.title.trim() !== '');
  const needle = query.trim().toLowerCase();
  if (!needle) return titled;
  return titled.filter((thread) => [
    thread.title,
    thread.preview,
    thread.model_id,
    thread.source_label,
    thread.read_only_reason,
    thread.working_dir, thread.project_dir,
    ...thread.target_labels,
  ].join(' ').toLowerCase().includes(needle));
}

function threadCanShowUnreadDot(status: FlowerThreadStatus): boolean {
  return status === 'success' || status === 'failed' || status === 'canceled';
}

function threadShowsUnreadDot(item: FlowerThreadListItem): boolean {
  return item.read_status.is_unread === true && threadCanShowUnreadDot(item.status);
}

export function flowerThreadIndicator(
  item: FlowerThreadListItem,
  copy: FlowerThreadListCopy = DEFAULT_FLOWER_SURFACE_COPY.threadList,
): FlowerThreadIndicator {
  const showUnreadDot = threadShowsUnreadDot(item);
  const statusIndicator = (
    ariaStatus: string,
    visual: FlowerThreadIndicator['visual'],
    actionRequired = false,
  ): FlowerThreadIndicator => ({
    visual,
    attention: showUnreadDot ? 'unread' : 'none',
    actionRequired,
    ariaStatus,
    title: showUnreadDot ? `${ariaStatus}, ${copy.unread}` : ariaStatus,
  });
  if (flowerThreadIsStopping(item)) return statusIndicator(copy.stopping, 'wave');
  switch (item.status) {
    case 'running':
      return {
        visual: 'wave',
        attention: 'none',
        actionRequired: false,
        ariaStatus: copy.statuses.running,
        title: copy.statuses.running,
      };
    case 'waiting_user':
      return statusIndicator(copy.statuses.waiting_user, 'none', true);
    case 'waiting_approval':
      return statusIndicator(copy.statuses.waiting_approval, 'none', true);
    case 'success':
      return statusIndicator(copy.statuses.success, showUnreadDot ? 'dot' : 'none');
    case 'failed':
      return statusIndicator(copy.statuses.failed, showUnreadDot ? 'dot' : 'none');
    case 'canceled':
      return statusIndicator(copy.statuses.canceled, showUnreadDot ? 'dot' : 'none');
    case 'read_only':
      return statusIndicator(copy.statuses.read_only, 'none');
    default:
      return statusIndicator(copy.statuses.idle, 'none');
  }
}
