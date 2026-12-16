import type { FlowerPermissionType } from './contracts/flowerSurfaceContracts';

export const flowerPermissionTypes: readonly FlowerPermissionType[] = ['readonly', 'approval_required', 'workspace', 'auto_approval', 'full_access'];

export function usesSandbox(mode?: FlowerPermissionType) {
  return mode === 'workspace' || mode === 'auto_approval';
}

export function requiresProcessStop(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).includes('workspace_processes_running');
}
