import { containsLegacyTheme, readThemeLibrary, putCustomShellTheme } from '../../../../../../desktop/src/shared/customShellThemes';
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
