import { createSignal } from 'solid-js';
import { resolvePortableShellTheme, type FloeThemePreset } from '@floegence/floe-webapp-core/themes';
import { appearanceFeatures, appearanceParts, exportRedevenPreset } from '../../../desktop/src/shared/appearanceFields';
import { type ThemeLibrary } from '../../../desktop/src/shared/customShellThemes';

const [entries, setEntries] = createSignal<ThemeLibrary>([]);
export const themeStudioEntries = entries;
export const setThemeStudioEntries = (next?: ThemeLibrary) => setEntries(next ?? []);
export const themeStudioPresets = () => entries().map(entry => resolvePortableShellTheme(entry.id, entry.document));

export function themeStudioSelection(preset: FloeThemePreset, label: string) {
  const entry = entries().find(item => item.id === preset.name);
  const current = entry?.document ?? exportRedevenPreset(preset, label);
  return { currentID: entry?.id, parts: appearanceParts, features: appearanceFeatures, current };
}
