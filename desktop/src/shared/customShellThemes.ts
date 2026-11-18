import { builtInShellThemePresets, floeThemeContrastIssue, readFloeThemeDocument, resolveFloeThemeDocument, type FloeThemeDocument } from '@floegence/floe-webapp-core/themes';

export type CustomShellTheme = Readonly<{ id: string; document: FloeThemeDocument }>;
export type ThemeLibrary = readonly CustomShellTheme[];
const idPattern = /^custom-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const bases = new Map(builtInShellThemePresets.map(preset => [preset.name, preset]));

export function readThemeLibrary(value: unknown): ThemeLibrary {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw new Error('Invalid theme collection');
  const ids = new Set<string>();
  return value.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !idPattern.test(entry.id) || ids.has(entry.id)) throw new Error('Invalid theme ID');
    ids.add(entry.id);
    const document = readFloeThemeDocument(entry.document);
    const contrast = floeThemeContrastIssue(document);
    if (contrast) throw new Error(contrast);
    return { id: entry.id, document };
  });
}

export function themeEntryMode(entry: CustomShellTheme) { return bases.get(entry.document.base)?.mode; }

export function putCustomShellTheme(library: ThemeLibrary, document: unknown, newID: () => string, existingID?: string) {
  const entry = { id: existingID ?? `custom-${newID()}`, document: readFloeThemeDocument(document) };
  const index = library.findIndex(item => item.id === entry.id);
  if (existingID !== undefined && (index < 0 || themeEntryMode(library[index]) !== themeEntryMode(entry))) throw new Error('Theme no longer available in this mode');
  const entries = readThemeLibrary(index < 0 ? [entry, ...library] : library.map(item => item.id === entry.id ? entry : item));
  return { entry, entries, mode: themeEntryMode(entry) as 'light' | 'dark' };
}

export function customShellPreset(library: ThemeLibrary | undefined, id: string) {
  const entry = library?.find(item => item.id === id);
  return entry && resolveFloeThemeDocument(entry.id, entry.document);
}
