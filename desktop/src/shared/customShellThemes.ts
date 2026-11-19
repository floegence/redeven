import { portableContrastIssue, readPortableShellTheme, resolvePortableShellTheme, type PortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { appearanceFeatures, appearanceParts } from './appearanceFields';

export type CustomShellTheme = Readonly<{ id: string; document: PortableShellTheme }>;
export type ThemeLibrary = readonly CustomShellTheme[];
const idPattern = /^custom-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function containsLegacyTheme(value: unknown) {
  return Array.isArray(value) && value.some(entry => entry?.document?.version === 1);
}

export function readRedevenTheme(value: unknown): PortableShellTheme {
  const document = readPortableShellTheme(value);
  for (const feature of document.features) if (!appearanceFeatures.includes(feature)) throw new Error(`features.${feature}`);
  for (const part of Object.keys(document.parts ?? {})) if (!appearanceParts.includes(part)) throw new Error(`parts.${part}`);
  const contrast = portableContrastIssue(document);
  if (contrast) throw new Error(contrast);
  return document;
}

export function readThemeLibrary(value: unknown): ThemeLibrary {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw new Error('Invalid theme collection');
  const ids = new Set<string>();
  return value.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !idPattern.test(entry.id) || ids.has(entry.id)) throw new Error('Invalid theme ID');
    ids.add(entry.id);
    return { id: entry.id, document: readRedevenTheme(entry.document) };
  });
}

export function themeEntryMode(entry: CustomShellTheme) { return entry.document.mode; }

export function withoutCustomTheme<Entry extends { id: string }>(library: readonly Entry[], id: string) {
  const remaining = library.filter(entry => entry.id !== id);
  if (remaining.length === library.length) throw new Error('Custom theme no longer available');
  return remaining;
}

export function putCustomShellTheme(library: ThemeLibrary, document: unknown, newID: () => string, existingID?: string) {
  const entry = { id: existingID ?? `custom-${newID()}`, document: readPortableShellTheme(document) };
  const index = library.findIndex(item => item.id === entry.id);
  if (existingID === undefined && index >= 0) throw new Error('Theme ID already exists');
  if (existingID !== undefined && (index < 0 || themeEntryMode(library[index]) !== themeEntryMode(entry))) throw new Error('Theme no longer available in this mode');
  const entries = readThemeLibrary(index < 0 ? [entry, ...library] : library.map(item => item.id === entry.id ? entry : item));
  return { entry, entries, mode: themeEntryMode(entry) as 'light' | 'dark' };
}

export function customShellPreset(library: ThemeLibrary | undefined, id: string) {
  const entry = library?.find(item => item.id === id);
  return entry && resolvePortableShellTheme(entry.id, entry.document);
}
