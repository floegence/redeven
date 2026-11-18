import { createSignal } from 'solid-js';
import { resolveFloeThemeDocument, type FloeThemeDocument, type FloeThemePreset } from '@floegence/floe-webapp-core/themes';
import { type ThemeLibrary } from '../../../desktop/src/shared/customShellThemes';

const [entries, setEntries] = createSignal<ThemeLibrary>([]);
export const themeStudioEntries = entries;
export const setThemeStudioEntries = (next?: ThemeLibrary) => setEntries(next ?? []);
export const themeStudioPresets = () => entries().map(entry => resolveFloeThemeDocument(entry.id, entry.document));

export function themeStudioSelection(preset: FloeThemePreset, label: string) {
  const entry = entries().find(item => item.id === preset.name);
  return { currentID: entry?.id, current: entry?.document ?? { version: 1, base: preset.name, name: label, colors: {} } satisfies FloeThemeDocument };
}
