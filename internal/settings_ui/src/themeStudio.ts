import { createSignal } from 'solid-js';
import { exportShellTheme, resolvePortableShellTheme, type FloeThemePreset } from '@floegence/floe-webapp-core/themes';
import { appearanceFeatures, appearanceParts, redevenShellPresets } from '../../../desktop/src/shared/appearanceFields';
import { type ThemeLibrary } from '../../../desktop/src/shared/customShellThemes';

const [entries, setEntries] = createSignal<ThemeLibrary>([]);
export const themeStudioEntries = entries;
export const setThemeStudioEntries = (next?: ThemeLibrary) => setEntries(next ?? []);
export const themeStudioPresets = () => entries().map(entry => resolvePortableShellTheme(entry.id, entry.document));

export function themeStudioSelection(preset: FloeThemePreset, label: string) {
  const entry = entries().find(item => item.id === preset.name);
  const current = entry?.document ?? exportShellTheme(redevenShellPresets.find(item => item.name === preset.name) ?? preset);
  if (!entry) {
    current.name = label;
    for (const role of ['--card-foreground', '--sidebar-foreground', '--popover-foreground', '--accent-foreground', '--secondary-foreground', '--sidebar-accent-foreground']) {
      if (current.colors[role]?.toLowerCase() === current.colors['--foreground'].toLowerCase()) current.colors[role] = '@foreground';
    }
  }
  return { currentID: entry?.id, parts: appearanceParts, features: appearanceFeatures, current };
}
