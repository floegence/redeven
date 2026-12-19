import type { SettingsSection } from '../../../../../../settings_ui/src/settingsSession';
import type { useI18n } from '../../i18n';
import type { EnvSurfaceId } from '../../envViewMode';

export type StoragePart = Readonly<{ name: string; kind: string; bytes: number; files: number }>;
export type StorageEntry = Readonly<{
  id: string; path: string; related_paths?: readonly string[]; kind: string; backup: string; bytes: number; complete: boolean; present: boolean;
  sampled_at: number; files: number; directories: number; parts: readonly StoragePart[] | null; other_bytes: number; other_count: number;
}>;
export type StorageSnapshot = Readonly<{
  entries: readonly StorageEntry[]; scanning: boolean; completed: number; sampled_at: number;
  volume: Readonly<{ total: number; free: number; used: number }> | null;
}>;
export type StorageDestination = Readonly<
  { kind: 'settings'; section: SettingsSection } | { kind: 'surface'; surface: EnvSurfaceId }
  | { kind: 'thread'; threadID: string; tessivenCanvasID?: string } | { kind: 'apps' } | { kind: 'files'; path: string } | { kind: 'workbench' } | { kind: 'canvas' } | { kind: 'automation' } | { kind: 'docs' }
>;

// IMPORTANT: Inventory grants no deletion or migration authority. Only explicit
// owner routes are actionable; never send an opaque store to a generic file editor.
export function storageDestination(entry: StorageEntry): StorageDestination | undefined {
  switch (entry.id) {
    case 'configuration': return { kind: 'settings', section: 'config' };
    case 'credentials': return { kind: 'settings', section: 'flower_providers' };
    case 'flower': case 'flower_media': case 'read_state': return { kind: 'surface', surface: 'ai' };
    case 'apps': case 'app_drafts': return { kind: 'apps' };
    case 'mcp': case 'skills': return { kind: 'settings', section: 'extensions' };
    case 'computer': return { kind: 'settings', section: 'browser' };
    case 'task_files': return { kind: 'surface', surface: 'ai' };
    case 'services': case 'service_registry': return { kind: 'surface', surface: 'ports' };
    case 'containers': return { kind: 'surface', surface: 'containers' };
    case 'access': case 'access_identity': case 'tls': case 'web_entry': return { kind: 'settings', section: 'config' };
    case 'code': return { kind: 'surface', surface: 'codespaces' };
    case 'terminal': return { kind: 'settings', section: 'terminal' };
    case 'favorites': return { kind: 'surface', surface: 'files' };
    case 'documents': return { kind: 'docs' };
    case 'automation': return { kind: 'automation' };
    case 'tessiven': return { kind: 'canvas' };
    case 'workbench': return { kind: 'workbench' };
    // Mixed caches, audit and coordination stores have no single cleanup UI.
    default: return undefined;
  }
}
export function storageActionLabel(i18n: ReturnType<typeof useI18n>, destination: StorageDestination, owner: string) {
  if (destination.kind === 'apps') return i18n.t('storage.openOwner', { owner: i18n.t('uiCopy.app.centerTitle') });
  if (destination.kind === 'settings' && destination.section === 'config') return i18n.t('settingsDesign.viewConfigLocation');
  return i18n.t('storage.openOwner', { owner });
}

export function orderStorageEntries(entries: readonly StorageEntry[]): StorageEntry[] {
  return [...entries].sort((a, b) => b.bytes - a.bytes || Number(b.present) - Number(a.present) || a.id.localeCompare(b.id));
}
export function formatStorageBytes(bytes: number, locale: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
  const power = Math.min(units.length - 1, bytes > 0 ? Math.floor(Math.log(bytes) / Math.log(1000)) : 0);
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[power], maximumFractionDigits: power === 0 ? 0 : 1 }).format(bytes / 1000 ** power);
}

// Physical placement remains unchanged; product accounting follows ownership.
// An incomplete component makes the aggregate unavailable, never a partial sum.
export function isFlowerStorageEntry(entry: StorageEntry): boolean {
  return entry.id === 'flower' || entry.id === 'task_files' || entry.id === 'flower_media';
}
export function groupStorageEntries(entries: readonly StorageEntry[]): StorageEntry[] {
  const components = entries.filter(isFlowerStorageEntry);
  const rest = entries.filter(entry => !isFlowerStorageEntry(entry));
  if (!components.length) return rest;
  const base = components.find(entry => entry.id === 'flower') ?? components[0];
  const complete = components.every(entry => entry.complete);
  return [...rest, { ...base, id: 'flower', complete,
    present: components.some(entry => entry.present),
    sampled_at: Math.min(...components.map(entry => entry.sampled_at)),
    bytes: complete ? components.reduce((sum, entry) => sum + entry.bytes, 0) : 0,
    files: complete ? components.reduce((sum, entry) => sum + entry.files, 0) : 0,
    directories: complete ? components.reduce((sum, entry) => sum + entry.directories, 0) : 0,
    parts: null, other_bytes: 0, other_count: 0,
  }];
}
export type StorageTask = StorageEntry & Readonly<{ title: string; tessiven_canvas_id?: string; available: boolean; can_clean: boolean }>;
export type StorageTaskPage = Readonly<{ entries: readonly StorageTask[]; next_cursor: string }>;
export type StorageCache = Readonly<{ id: string; owner: string; name: string; state: 'ready' | 'in_use' | 'unavailable'; bytes: number; files: number }>;
