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
}>;

export const FLOWER_DIRECTORY_PAGE_SIZE = 6;

export function flowerDirectoryName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

// A thread's private cwd is storage, not a project grouping key.
export function flowerThreadProjectDirectory(thread: FlowerThreadListItem): string {
  return (thread.project_dir ?? (thread.thread_workspace ? '' : thread.working_dir)).trim();
}

export function groupFlowerThreadsByDirectory(threads: readonly FlowerThreadListItem[], order: readonly string[]): FlowerDirectoryGroup[] {
  const byPath = new Map<string, { path: string; threads: FlowerThreadListItem[]; runningCount: number }>();
  const sorted = [...threads].sort((a, b) => b.created_at_ms - a.created_at_ms || a.thread_id.localeCompare(b.thread_id));
  for (const thread of sorted) {
    const path = flowerThreadProjectDirectory(thread);
    let group = byPath.get(path);
    if (!group) { group = { path, threads: [], runningCount: 0 }; byPath.set(path, group); }
    // Pins have one global owner. Keep their workspace available for new chats,
    // but never duplicate their rows or count their visible activity as hidden.
    if (thread.pinned) continue;
    group.threads.push(thread);
    if (thread.status === 'running' || flowerThreadIsStopping(thread)) group.runningCount++;
  }
  const remaining = new Set(byPath.keys());
  const ordered: FlowerDirectoryGroup[] = [];
  for (const path of order) if (remaining.delete(path)) ordered.push(byPath.get(path)!);
  for (const path of remaining) ordered.push(byPath.get(path)!);
  return ordered;
}

export function moveFlowerDirectory(order: readonly string[], path: string, anchor: string, placement: 'before' | 'after'): string[] {
  if (path === anchor || !order.includes(path) || !order.includes(anchor)) return [...order];
  const next = order.filter(value => value !== path);
  next.splice(next.indexOf(anchor) + (placement === 'after' ? 1 : 0), 0, path);
  return next;
}

function threadGroupTime(thread: FlowerThreadListItem): number {
  return thread.created_at_ms;
}

export function groupFlowerThreadsByDate(threads: readonly FlowerThreadListItem[]): { group: TimeGroup; threads: FlowerThreadListItem[] }[] {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86_400_000;
  const dayOfWeek = now.getDay();
  const weekStart = todayStart - ((dayOfWeek === 0 ? 6 : dayOfWeek - 1) * 86_400_000);
  const groups: Record<TimeGroup, FlowerThreadListItem[]> = {
    today: [],
    yesterday: [],
    this_week: [],
    older: [],
  };
  for (const thread of threads) {
    const ts = threadGroupTime(thread);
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

export function groupFlowerThreadItems(threads: readonly FlowerThreadListItem[]): FlowerThreadGroup[] {
  const pinned = threads
    .filter((thread) => thread.pinned)
    .sort(comparePinnedFlowerThreads);
  const regular = threads
    .filter((thread) => !thread.pinned)
    .sort((a, b) => b.created_at_ms - a.created_at_ms || a.thread_id.localeCompare(b.thread_id));
  const out: FlowerThreadGroup[] = [];
  if (pinned.length > 0) {
    out.push({ kind: 'pinned', threads: pinned });
  }
  out.push(...groupFlowerThreadsByDate(regular).map((group) => ({ kind: 'time' as const, ...group })));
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
