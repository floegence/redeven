import { batch, createSignal } from 'solid-js';
import { withoutCustomTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import type { PersistApi } from '@floegence/floe-webapp-core';
import { readTerminalTheme, type TerminalThemeDocument } from './terminalThemeDocument';
import { createClientId } from '../utils/clientId';
import {
  isTerminalThemeName,
  normalizeTerminalThemeName,
  type TerminalThemeName,
} from '@floegence/floeterm-terminal-web';
import {
  DEFAULT_TERMINAL_FONT_FAMILY_ID,
  DEFAULT_TERMINAL_FONT_SIZE,
  TERMINAL_MAX_FONT_SIZE,
  TERMINAL_MIN_FONT_SIZE,
  normalizeTerminalFontFamilyId,
  normalizeTerminalFontSize,
} from './terminalGeometry';

// Terminal preferences are global: settings from any TerminalPanel should affect all terminal instances.
// We keep a module-level singleton store and persist values through Floe's PersistApi.

export const TERMINAL_FOLLOW_INPUT_PERSIST_KEY = 'terminal:follow_input';
export const TERMINAL_THEME_PERSIST_KEY = 'terminal:theme';
export const TERMINAL_FONT_SIZE_PERSIST_KEY = 'terminal:font_size';
export const TERMINAL_FONT_FAMILY_PERSIST_KEY = 'terminal:font_family';
export const TERMINAL_MOBILE_INPUT_MODE_PERSIST_KEY = 'terminal:mobile_input_mode';
export const TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY = 'terminal:work_indicator_enabled';

export type TerminalMobileInputMode = 'floe' | 'system';
export type TerminalUserTheme = 'system' | TerminalThemeName;
export const DEFAULT_TERMINAL_THEME: TerminalThemeName = 'dark';
export {
  DEFAULT_TERMINAL_FONT_FAMILY_ID,
  DEFAULT_TERMINAL_FONT_SIZE,
  TERMINAL_MAX_FONT_SIZE,
  TERMINAL_MIN_FONT_SIZE,
};
export const DEFAULT_TERMINAL_MOBILE_INPUT_MODE: TerminalMobileInputMode = 'floe';
export const DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED = false;

const [terminalFollowInput, setTerminalFollowInput] = createSignal(true);

let initialized = false;
let persistRef: PersistApi | null = null;

const normalizeTerminalMobileInputMode = (value: unknown): TerminalMobileInputMode => {
  return String(value ?? '').trim() === 'system' ? 'system' : 'floe';
};

export const resolveTerminalUserTheme = (value: unknown): TerminalUserTheme => {
  const normalized = String(value ?? '').trim();
  return normalized === 'system' ? 'system' : normalizeTerminalThemeName(normalized);
};

const normalizeTerminalWorkIndicatorEnabled = (value: unknown): boolean => {
  if (typeof value === 'boolean') {
    return value;
  }
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) {
    return DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED;
  }
  return !['false', '0', 'off', 'no'].includes(normalized);
};

const [terminalUserTheme, setTerminalUserTheme] = createSignal<string>(DEFAULT_TERMINAL_THEME);
type TerminalThemeEntry = { id: string; document: TerminalThemeDocument };
const [customThemes, setCustomThemes] = createSignal<readonly TerminalThemeEntry[]>([]);

function readThemeState(value: unknown): { selected: string; library: TerminalThemeEntry[] } {
  if (typeof value === 'string') return {selected: value.trim() || DEFAULT_TERMINAL_THEME, library: []};
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 || !('selected' in value) || typeof value.selected !== 'string' || !('library' in value) || !Array.isArray(value.library) || value.library.length > 100) throw new Error('Invalid terminal theme library');
  const ids = new Set<string>();
  const library = value.library.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^custom-[\da-f-]{36}$/i.test(entry.id) || ids.has(entry.id)) throw new Error('Invalid terminal theme ID');
    ids.add(entry.id);
    return {id: entry.id, document: readTerminalTheme(entry.document)};
  });
  return {selected:value.selected, library};
}

function storedThemes() { return readThemeState(persistRef?.load<unknown>(TERMINAL_THEME_PERSIST_KEY, DEFAULT_TERMINAL_THEME) ?? DEFAULT_TERMINAL_THEME); }

function saveThemeState(selected: string, library: TerminalThemeEntry[], verify = library.length > 0) {
  if (!persistRef) throw new Error('Terminal preferences unavailable');
  const value = library.length ? {version:1, selected, library} : selected;
  persistRef.save(TERMINAL_THEME_PERSIST_KEY, value);
  if (verify && JSON.stringify(persistRef.load(TERMINAL_THEME_PERSIST_KEY, null)) !== JSON.stringify(value)) throw new Error('Could not persist terminal theme library');
  batch(() => { setCustomThemes(library); setTerminalUserTheme(selected); });
}

export function removeTerminalTheme(id: string) {
  const { library, selected } = storedThemes();
  saveThemeState(selected === id ? DEFAULT_TERMINAL_THEME : selected, withoutCustomTheme(library, id), true);
}

export function installTerminalTheme(value: unknown, existingID?: string) {
  const document = readTerminalTheme(value), {library} = storedThemes();
  if (existingID && !library.some(entry => entry.id === existingID) || !existingID && library.length >= 100) throw new Error('Terminal theme library changed or full');
  const entry = {id: existingID ?? `custom-${createClientId()}`, document};
  saveThemeState(entry.id, existingID ? library.map(item => item.id === existingID ? entry : item) : [entry, ...library]);
}
const [terminalFontSize, setTerminalFontSize] = createSignal<number>(DEFAULT_TERMINAL_FONT_SIZE);
const [terminalFontFamilyId, setTerminalFontFamilyId] = createSignal<string>(DEFAULT_TERMINAL_FONT_FAMILY_ID);
const [terminalMobileInputMode, setTerminalMobileInputMode] = createSignal<TerminalMobileInputMode>(DEFAULT_TERMINAL_MOBILE_INPUT_MODE);
const [terminalWorkIndicatorEnabled, setTerminalWorkIndicatorEnabled] = createSignal<boolean>(DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED);

export function ensureTerminalPreferencesInitialized(persist: PersistApi) {
  if (initialized) return;
  initialized = true;
  persistRef = persist;
  setTerminalFollowInput(persist.load<boolean>(TERMINAL_FOLLOW_INPUT_PERSIST_KEY, true) !== false);

  try { const state = storedThemes(); setCustomThemes(state.library); setTerminalUserTheme(state.selected); }
  catch (error) { console.error('Could not read terminal theme library', error); }

  const loadedSize = persist.load<number>(TERMINAL_FONT_SIZE_PERSIST_KEY, DEFAULT_TERMINAL_FONT_SIZE);
  setTerminalFontSize(normalizeTerminalFontSize(loadedSize));

  const loadedFamily = persist.load<string>(TERMINAL_FONT_FAMILY_PERSIST_KEY, DEFAULT_TERMINAL_FONT_FAMILY_ID);
  setTerminalFontFamilyId(normalizeTerminalFontFamilyId(loadedFamily));

  const loadedMobileInputMode = persist.load<TerminalMobileInputMode>(TERMINAL_MOBILE_INPUT_MODE_PERSIST_KEY, DEFAULT_TERMINAL_MOBILE_INPUT_MODE);
  setTerminalMobileInputMode(normalizeTerminalMobileInputMode(loadedMobileInputMode));

  const loadedWorkIndicatorEnabled = persist.load<boolean>(
    TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY,
    DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED,
  );
  setTerminalWorkIndicatorEnabled(normalizeTerminalWorkIndicatorEnabled(loadedWorkIndicatorEnabled));
}

export function useTerminalPreferences() {
  const setUserTheme = (value: string) => {
    const normalized = (value ?? '').trim();
    try {
      const {library} = storedThemes();
      if (normalized !== 'system' && !isTerminalThemeName(normalized) && !library.some(entry => entry.id === normalized)) return false;
      saveThemeState(normalized, library);
      return true;
    } catch { return false; }
  };

  const setFontSize = (value: number) => {
    const next = normalizeTerminalFontSize(value);
    setTerminalFontSize(next);
    persistRef?.debouncedSave(TERMINAL_FONT_SIZE_PERSIST_KEY, next);
  };

  const setFontFamily = (id: string) => {
    const next = normalizeTerminalFontFamilyId(id);
    setTerminalFontFamilyId(next);
    persistRef?.debouncedSave(TERMINAL_FONT_FAMILY_PERSIST_KEY, next);
  };

  const setMobileInputMode = (value: TerminalMobileInputMode | string) => {
    const next = normalizeTerminalMobileInputMode(value);
    setTerminalMobileInputMode(next);
    persistRef?.debouncedSave(TERMINAL_MOBILE_INPUT_MODE_PERSIST_KEY, next);
  };

  const setWorkIndicatorEnabled = (value: boolean) => {
    const next = normalizeTerminalWorkIndicatorEnabled(value);
    setTerminalWorkIndicatorEnabled(next);
    persistRef?.debouncedSave(TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY, next);
  };

  return {
    followInput: terminalFollowInput,
    setFollowInput: (value: boolean) => {
      setTerminalFollowInput(value);
      persistRef?.debouncedSave(TERMINAL_FOLLOW_INPUT_PERSIST_KEY, value);
    },
    userTheme: terminalUserTheme,
    customThemes,
    customTheme: (id: string) => customThemes().find(entry => entry.id === id)?.document,
    fontSize: terminalFontSize,
    fontFamilyId: terminalFontFamilyId,
    mobileInputMode: terminalMobileInputMode,
    workIndicatorEnabled: terminalWorkIndicatorEnabled,
    setUserTheme,
    setFontSize,
    setFontFamily,
    setMobileInputMode,
    setWorkIndicatorEnabled,
  };
}
