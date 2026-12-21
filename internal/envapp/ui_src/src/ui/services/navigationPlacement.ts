import { readRendererScopedUIStorageJSON, writeRendererScopedUIStorageJSON } from './uiStorage';
import { ACTIVITY_MORE_PAGES, activityBuiltinPinsStorageKey, loadActivityBuiltinPins } from './activityBuiltinPins';

export const ACTIVITY_BUILTINS = [
  'ai',
  'files',
  'terminal',
  'monitor',
  'codespaces',
  'ports',
  'applications',
  'containers',
  'tessiven',
  'automation',
  'docs',
  'projects',
] as const;
export type ActivityBuiltin = (typeof ACTIVITY_BUILTINS)[number];
export type NavigationPlacement = 'activity' | 'workbench';
export type BarPlacement = Readonly<{
  hidden: readonly string[];
  order: readonly string[];
}>;
export type NavigationPlacements = Readonly<{
  activity: BarPlacement;
  workbench: BarPlacement;
}>;
const defaultActivityHidden = ACTIVITY_MORE_PAGES;
const normalize = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== ''))]
    : [];
export function normalizeActivityBar<T extends BarPlacement>(bar: T): T {
  const keep = (id: string) => id !== 'dashboard';
  if (!bar.hidden.includes('dashboard') && !bar.order.includes('dashboard')) return bar;
  return {
    ...bar,
    hidden: bar.hidden.filter(keep),
    order: bar.order.filter(keep),
  };
}
const normalizeBar = (value: unknown): BarPlacement => {
  const record = value && typeof value === 'object' ? (value as Partial<BarPlacement>) : {};
  return { hidden: normalize(record.hidden), order: normalize(record.order) };
};
export const navigationPlacementStorageKey = (environmentID: string) =>
  `redeven.navigation-placement:${environmentID.trim() || 'default'}`;
export function loadNavigationPlacements(environmentID: string | null): NavigationPlacements {
  if (environmentID === null)
    return { activity: { hidden: defaultActivityHidden, order: [] }, workbench: { hidden: [], order: [] } };
  const saved = readRendererScopedUIStorageJSON<{
    version?: unknown;
    activity?: unknown;
    workbench?: unknown;
  } | null>(navigationPlacementStorageKey(environmentID), null);
  const legacyPins = loadActivityBuiltinPins(activityBuiltinPinsStorageKey(environmentID));
  if (saved?.version === 1) {
    const bar = normalizeBar(saved.activity);
    const activity = normalizeActivityBar(bar);
    if (activity !== bar) {
      writeRendererScopedUIStorageJSON(navigationPlacementStorageKey(environmentID), {
        ...saved,
        activity: { ...(saved.activity as object), ...activity },
      });
    }
    return { activity, workbench: normalizeBar(saved.workbench) };
  }
  return {
    activity: {
      hidden: defaultActivityHidden.filter((id) => !legacyPins.includes(id)),
      order: [],
    },
    workbench: { hidden: [], order: [] },
  };
}
export function saveNavigationPlacements(environmentID: string, value: NavigationPlacements): void {
  writeRendererScopedUIStorageJSON(navigationPlacementStorageKey(environmentID), {
    version: 1,
    activity: normalizeActivityBar(normalizeBar(value.activity)),
    workbench: normalizeBar(value.workbench),
  });
}
export function setBarPinned(value: BarPlacement, id: string, pinned: boolean): BarPlacement {
  return {
    ...value,
    hidden: pinned ? value.hidden.filter((entry) => entry !== id) : [...new Set([...value.hidden, id])],
  };
}
/** Replace only visible slots, retaining unavailable and unpinned entries for their return. */
export function setBarOrder(value: BarPlacement, visible: readonly string[]): BarPlacement {
  const ordered = normalize(visible);
  const remaining = [...ordered];
  const merged = value.order.map((key) => (ordered.includes(key) ? remaining.shift()! : key));
  return { ...value, order: [...merged, ...remaining] };
}
export function orderBarItems<T extends { id: string }>(items: readonly T[], order: readonly string[]): T[] {
  const positions = new Map(order.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
}
