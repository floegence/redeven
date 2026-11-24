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

function islandRowActivity(row: FlowerIslandRow) {
  if (row.status === 'running') return 'running';
  if (row.status === 'waiting_user' || row.status === 'waiting_approval') return 'waiting';
  return undefined;
}

export function islandRowCategory(row: FlowerIslandRow) {
  return islandRowActivity(row) ?? (row.unread ? 'unread' : undefined);
}

export function countIslandRows(rows: readonly FlowerIslandRow[] | undefined) {
  const counts = { running: 0, waiting: 0, unread: 0, known: rows !== undefined };
  for (const row of rows ?? []) {
    const category = islandRowCategory(row);
    if (category) counts[category]++;
  }
  return counts;
}

export type FlowerIslandCounts = ReturnType<typeof countIslandRows>;
export const hasIslandCounts = (counts: FlowerIslandCounts) => Boolean(counts.running || counts.waiting || counts.unread);

const isResult = (row: FlowerIslandRow) => row.status === 'success' || row.status === 'failed' || row.status === 'canceled';

export function projectIslandPreview(rows: readonly FlowerIslandRow[]) {
  const limit = 3;
  const waiting: FlowerIslandRow[] = [];
  const running: FlowerIslandRow[] = [];
  const unread: FlowerIslandRow[] = [];
  let unreadResults = 0;
  for (const row of rows) {
    const category = islandRowCategory(row);
    if (category === 'waiting') {
      waiting.push(row);
      if (waiting.length === limit) break;
    } else if (category === 'running') {
      if (running.length < limit) running.push(row);
    } else if (category === 'unread' && isResult(row) && !row.queued) {
      unreadResults++;
      if (unread.length < limit) unread.push(row);
    }
  }
  if (waiting.length || running.length) return { rows: [...waiting, ...running].slice(0, limit), unreadResults: 0 };
  return { rows: unread, unreadResults };
}

export function flowerIslandTransitions(previous: readonly FlowerIslandRow[], next: readonly FlowerIslandRow[]) {
  const before = new Map(previous.map(row => [row.id, row]));
  return next.filter(row => {
    const old = before.get(row.id);
    if (!old || old.status === row.status) return false;
    return islandRowActivity(row) === 'waiting' || (Boolean(islandRowActivity(old) || old.queued) && isResult(row) && !row.queued);
  });
}
