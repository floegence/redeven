import { readRendererScopedUIStorageJSON, writeRendererScopedUIStorageJSON } from './uiStorage';

export const ACTIVITY_MORE_PAGES = ['codespaces', 'tessiven', 'containers', 'dashboard'] as const;
export type ActivityMorePage = typeof ACTIVITY_MORE_PAGES[number];

export function activityBuiltinPinsStorageKey(environmentID: string): string {
  return `redeven.activity-builtin-pins:${environmentID.trim() || 'default'}`;
}

function normalizePins(value: unknown): ActivityMorePage[] {
  return Array.isArray(value) ? ACTIVITY_MORE_PAGES.filter(page => value.includes(page)) : [];
}

export function loadActivityBuiltinPins(key: string): ActivityMorePage[] {
  const saved = readRendererScopedUIStorageJSON<{ version?: unknown; pages?: unknown } | null>(key, null);
  return saved?.version === 1 ? normalizePins(saved.pages) : [];
}

export function saveActivityBuiltinPins(key: string, pages: readonly ActivityMorePage[]): void {
  writeRendererScopedUIStorageJSON(key, { version: 1, pages: normalizePins(pages) });
}
