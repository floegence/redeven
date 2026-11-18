import { readThemeLibrary, putCustomShellTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import { resolveUIStorage } from './uiStorage';
import { createClientId } from '../utils/clientId';
import { setThemeStudioEntries } from '../../../../../settings_ui/src/themeStudio';

const key = (namespace: string) => `${namespace}-theme-library`;
function read(namespace: string) {
  const raw = resolveUIStorage().getItem(key(namespace));
  return readThemeLibrary(raw === null ? undefined : JSON.parse(raw));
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
