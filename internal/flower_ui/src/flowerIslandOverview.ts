import type { FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { JSX } from 'solid-js';

export type FlowerConversationAction = Readonly<{
  id: string; label: string; icon: () => JSX.Element; disabled?: boolean; run: (source: HTMLElement) => void;
}>;

export type FlowerIslandRow = Readonly<{
  id: string; title: string; status: FlowerThreadSnapshot['status']; unread: boolean; queued: boolean;
}>;
export type FlowerIslandActions = Readonly<{
  compose?: () => void; resume: () => void;
  threadID: () => string;
  title: () => string; draftBody: () => HTMLElement | undefined; tools: () => readonly FlowerConversationAction[];
}>;

export function sameFlowerIslandRows(previous: readonly FlowerIslandRow[], next: readonly FlowerIslandRow[]) {
  return previous.length === next.length && previous.every((row, index) => {
    const other = next[index];
    return row.id === other.id && row.title === other.title && row.status === other.status && row.unread === other.unread && row.queued === other.queued;
  });
}

export function islandRowActivity(row: FlowerIslandRow) {
  if (row.status === 'running') return 'running';
  if (row.status === 'waiting_user' || row.status === 'waiting_approval') return 'waiting';
  return undefined;
}

export function countIslandRows(rows: readonly FlowerIslandRow[] | undefined) {
  const counts = { running: 0, waiting: 0, unread: 0, known: rows !== undefined };
  for (const row of rows ?? []) {
    const activity = islandRowActivity(row);
    if (activity) counts[activity]++;
    if (row.unread) counts.unread++;
  }
  return counts;
}

export type FlowerIslandCounts = ReturnType<typeof countIslandRows>;
export const hasIslandCounts = (counts: FlowerIslandCounts) => Boolean(counts.running || counts.waiting || counts.unread);

export function flowerIslandTransitions(previous: readonly FlowerIslandRow[], next: readonly FlowerIslandRow[]) {
  const before = new Map(previous.map(row => [row.id, row]));
  return next.filter(row => {
    const old = before.get(row.id);
    if (!old || old.status === row.status) return false;
    return islandRowActivity(row) === 'waiting' || (Boolean(islandRowActivity(old) || old.queued) && ['success', 'failed', 'canceled'].includes(row.status));
  });
}
