import type { TerminalReferenceMode } from '../../../../../flower_ui/src/composer/terminalReferences';
import { createSignal } from 'solid-js';
import { changePersonalUI, personalValue } from './personalUI';
import { withoutCustomTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import type { PersistApi, useTheme } from '@floegence/floe-webapp-core';
import { resolveSystemTerminalThemeColors } from './systemTerminalTheme';
import { readTerminalTheme, terminalPreset } from './terminalThemeDocument';
import { createClientId } from '../utils/clientId';
import { getThemeColors, type TerminalThemeColors } from '@floegence/floeterm-terminal-web/semantic';
import {
  DEFAULT_TERMINAL_FONT_FAMILY_ID,
  DEFAULT_TERMINAL_FONT_SIZE,
  TERMINAL_MAX_FONT_SIZE,
  TERMINAL_MIN_FONT_SIZE,
  normalizeTerminalFontFamilyId,
  normalizeTerminalFontSize,
} from './terminalGeometry';

// Terminal panels and container sessions share the personal UI palette. Device settings use Floe persistence.

export const TERMINAL_FOLLOW_INPUT_PERSIST_KEY = 'terminal:follow_input';
export const TERMINAL_THEME_PERSIST_KEY = 'terminal:theme';
export const TERMINAL_FONT_SIZE_PERSIST_KEY = 'terminal:font_size';
export const TERMINAL_FONT_FAMILY_PERSIST_KEY = 'terminal:font_family';
export const TERMINAL_MOBILE_INPUT_MODE_PERSIST_KEY = 'terminal:mobile_input_mode';
export const TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY = 'terminal:work_indicator_enabled';

export type TerminalMobileInputMode = 'floe' | 'system';
export const DEFAULT_TERMINAL_THEME = 'dark';
export {
  DEFAULT_TERMINAL_FONT_FAMILY_ID,
  DEFAULT_TERMINAL_FONT_SIZE,
  TERMINAL_MAX_FONT_SIZE,
  TERMINAL_MIN_FONT_SIZE,
};
export const DEFAULT_TERMINAL_MOBILE_INPUT_MODE: TerminalMobileInputMode = 'floe';
export const DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED = false;

const referenceModeKey = 'terminal:ask_reference';
const [referenceMode, setReferenceMode] = createSignal<TerminalReferenceMode>('ask');
const [terminalFollowInput, setTerminalFollowInput] = createSignal(true);

let initialized = false;
let persistRef: PersistApi | null = null;

const normalizeTerminalMobileInputMode = (value: unknown): TerminalMobileInputMode => {
  return String(value ?? '').trim() === 'system' ? 'system' : 'floe';
};

function terminalThemeColors(theme: Pick<ReturnType<typeof useTheme>, 'resolvedTheme' | 'shellPresetForMode'>): TerminalThemeColors {
  const { selected, library } = personalValue('terminal');
  if (selected === 'system') {
    const mode = theme.resolvedTheme();
    return resolveSystemTerminalThemeColors(getThemeColors(mode), theme.shellPresetForMode(mode)?.tokens?.[mode]);
  }
  return library.find(entry => entry.id === selected)?.document.colors
    ?? terminalPreset(selected)?.colors
    ?? getThemeColors(DEFAULT_TERMINAL_THEME);
}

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

const terminalUserTheme = () => personalValue('terminal').selected;
const customThemes = () => personalValue('terminal').library;

export function removeTerminalTheme(id: string) {
  return changePersonalUI('terminal', ({library,selected}) => ({selected:selected === id ? DEFAULT_TERMINAL_THEME : selected,library:withoutCustomTheme(library,id)}));
}

export function installTerminalTheme(value: unknown, existingID?: string) {
  const document = readTerminalTheme(value);
  return changePersonalUI('terminal', ({library}) => {
  if (existingID && !library.some(entry => entry.id === existingID) || !existingID && library.length >= 100) throw new Error('Terminal theme library changed or full');
  const entry = {id: existingID ?? `custom-${createClientId()}`, document};
    return {selected:entry.id,library:existingID ? library.map(item => item.id === existingID ? entry : item) : [entry,...library]};
  });
}
const [terminalFontSize, setTerminalFontSize] = createSignal<number>(DEFAULT_TERMINAL_FONT_SIZE);
const [terminalFontFamilyId, setTerminalFontFamilyId] = createSignal<string>(DEFAULT_TERMINAL_FONT_FAMILY_ID);
const [terminalMobileInputMode, setTerminalMobileInputMode] = createSignal<TerminalMobileInputMode>(DEFAULT_TERMINAL_MOBILE_INPUT_MODE);
const [terminalWorkIndicatorEnabled, setTerminalWorkIndicatorEnabled] = createSignal<boolean>(DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED);

export function ensureTerminalPreferencesInitialized(persist: PersistApi) {
  if (initialized) return;
  initialized = true;
  persistRef = persist;
  const mode = persist.load<string>(referenceModeKey, 'ask');
  setReferenceMode(mode === 'automatic' || mode === 'selected' || mode === 'off' ? mode : 'ask');
  setTerminalFollowInput(persist.load<boolean>(TERMINAL_FOLLOW_INPUT_PERSIST_KEY, true) !== false);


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
  const setUserTheme = async (value: string) => {
    const normalized = (value ?? '').trim();
    try {
      const library = customThemes();
      if (normalized !== 'system' && !terminalPreset(normalized) && !library.some(entry => entry.id === normalized)) return false;
      await changePersonalUI('terminal', current => ({...current, selected:normalized}));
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
    referenceMode,
    setReferenceMode: (mode: TerminalReferenceMode) => {
      setReferenceMode(mode);
      persistRef?.debouncedSave(referenceModeKey, mode);
    },
    followInput: terminalFollowInput,
    setFollowInput: (value: boolean) => {
      setTerminalFollowInput(value);
      persistRef?.debouncedSave(TERMINAL_FOLLOW_INPUT_PERSIST_KEY, value);
    },
    userTheme: terminalUserTheme,
    themeColors: terminalThemeColors,
    themeMode: (theme: Pick<ReturnType<typeof useTheme>, 'resolvedTheme'>) => {
      const { selected, library } = personalValue('terminal');
      if (selected === 'system') return theme.resolvedTheme();
      return library.find(entry => entry.id === selected)?.document.mode ?? terminalPreset(selected)?.appearance ?? DEFAULT_TERMINAL_THEME;
    },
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
