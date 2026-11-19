import { containsLegacyTheme, readThemeLibrary, putCustomShellTheme, withoutCustomTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import { BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core/themes';
import type { useTheme } from '@floegence/floe-webapp-core';
import { resolveUIStorage } from './uiStorage';
import { createClientId } from '../utils/clientId';
import { setThemeStudioEntries } from '../../../../../settings_ui/src/themeStudio';
import { desktopThemeBridge } from './desktopTheme';

const key = (namespace: string) => `${namespace}-theme-library`;
function read(namespace: string) {
  const storage = resolveUIStorage();
  const raw = storage.getItem(key(namespace));
  const source: unknown = raw === null ? undefined : JSON.parse(raw);
  const library = readThemeLibrary(source);
  if (containsLegacyTheme(source)) storage.setItem(key(namespace), JSON.stringify(library));
  return library;
}

export function observeBrowserThemeLibrary(namespace: string) {
  const load = () => {
    try { setThemeStudioEntries(read(namespace)); }
    catch (error) { console.error('Could not load theme library', error); }
  };
  load();
  const storage = (event: StorageEvent) => { if (event.key === key(namespace) || event.key === null) load(); };
  window.addEventListener('storage', storage);
  return () => window.removeEventListener('storage', storage);
}

export function saveBrowserTheme(namespace: string, doc: unknown, existingID?: string) {
  const { entries, entry, mode } = putCustomShellTheme(read(namespace), doc, createClientId, existingID);
  resolveUIStorage().setItem(key(namespace), JSON.stringify(entries));
  setThemeStudioEntries(entries);
  return { mode, id: entry.id };
}

export async function installClientTheme(namespace: string, doc: unknown, select: (mode: 'light' | 'dark', id: string) => boolean | Promise<boolean>, existingID?: string) {
  const bridge = desktopThemeBridge();
  if (bridge) {
    if (!bridge.saveCustomTheme) throw new Error('Desktop theme library unavailable');
    await bridge.saveCustomTheme(doc, existingID);
    return;
  }
  const saved = saveBrowserTheme(namespace, doc, existingID);
  if (!await select(saved.mode, saved.id)) throw new Error('Selection failed');
}

export async function removeClientTheme(namespace: string, id: string, theme: Pick<ReturnType<typeof useTheme>, 'shellPresetForMode' | 'setShellPreset'>) {
  const bridge = desktopThemeBridge();
  if (bridge) {
    if (!bridge.removeCustomTheme) throw new Error('Desktop theme removal unavailable');
    await bridge.removeCustomTheme(id);
    return;
  }
  const entries = withoutCustomTheme(read(namespace), id);
  resolveUIStorage().setItem(key(namespace), JSON.stringify(entries));
  for (const mode of ['light', 'dark'] as const) {
    if (theme.shellPresetForMode(mode)?.name === id) theme.setShellPreset(BUILT_IN_SHELL_THEME_DEFAULTS[mode]);
  }
  setThemeStudioEntries(entries);
}
