import type { FlowerPermissionType } from './contracts/flowerSurfaceContracts';

export const flowerPermissionTypes: readonly FlowerPermissionType[] = ['readonly', 'approval_required', 'workspace', 'auto_approval', 'full_access'];

export function usesSandbox(mode?: FlowerPermissionType) {
  return mode === 'workspace' || mode === 'auto_approval';
}

// These local acknowledgements only control explanatory UI. A change in
// permission always goes through the conversation or settings adapter.
const acknowledged = new Set<string>();
export function seenPermissionNotice(kind: 'auto_approval' | 'workspace', mark = false) {
  const key = 'flower.permission-notice.v1.' + kind;
  if (acknowledged.has(key)) return true;
  try {
    if (window.localStorage.getItem(key) === '1') return true;
    if (mark) window.localStorage.setItem(key, '1');
  } catch { /* Keep the acknowledgement for this page when storage is unavailable. */ }
  if (mark) acknowledged.add(key);
  return false;
}

export function requiresProcessStop(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).includes('workspace_processes_running');
}
