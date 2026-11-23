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

export const islandRowNeedsInput = (row: FlowerIslandRow) => row.status === 'waiting_user' || row.status === 'waiting_approval';
export const islandRowActive = (row: FlowerIslandRow) => row.status === 'running' || row.queued || islandRowNeedsInput(row);

export function flowerIslandTransitions(previous: readonly FlowerIslandRow[], next: readonly FlowerIslandRow[]) {
  const before = new Map(previous.map(row => [row.id, row]));
  return next.filter(row => {
    const old = before.get(row.id);
    if (!old || old.status === row.status) return false;
    return islandRowNeedsInput(row) || (islandRowActive(old) && ['success', 'failed', 'canceled'].includes(row.status));
  });
}
