import {
  isDesktopShellThemeSelection,
  normalizeDesktopShellThemeSelection,
  normalizeDesktopHexColor,
  type DesktopRendererThemeSnapshot,
  type DesktopThemeSnapshot,
} from './desktopTheme';

export const DESKTOP_THEME_GET_SNAPSHOT_CHANNEL = 'redeven-desktop:theme-get-snapshot';
export const DESKTOP_THEME_SET_SOURCE_CHANNEL = 'redeven-desktop:theme-set-source';
export const DESKTOP_THEME_SET_SHELL_THEME_CHANNEL = 'redeven-desktop:theme-set-shell-theme';
export const DESKTOP_THEME_UPDATED_CHANNEL = 'redeven-desktop:theme-updated';
export const DESKTOP_THEME_PROJECT_ENVIRONMENT_CHANNEL = 'redeven-desktop:theme-project-environment';
export const DESKTOP_THEME_SAVE_CUSTOM_CHANNEL = 'redeven-desktop:theme-save-custom';
export const DESKTOP_THEME_REMOVE_CUSTOM_CHANNEL = 'redeven-desktop:theme-remove-custom';

function compact(value: unknown): string {
  return String(value ?? '').trim();
}

export function desktopRendererThemeSnapshot(
  snapshot: DesktopThemeSnapshot,
): DesktopRendererThemeSnapshot {
  return {
    source: snapshot.source,
    resolvedTheme: snapshot.resolvedTheme,
    shellThemes: snapshot.shellThemes,
    activeShellTheme: snapshot.activeShellTheme,
    window: snapshot.window,
  };
}

export function normalizeDesktopThemeSnapshot(value: unknown): DesktopRendererThemeSnapshot | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Partial<DesktopRendererThemeSnapshot> & {
    window?: Partial<DesktopRendererThemeSnapshot['window']>;
  };
  const source = compact(candidate.source);
  const resolvedTheme = compact(candidate.resolvedTheme);
  const shellThemes = candidate.shellThemes;
  const activeShellTheme = compact(candidate.activeShellTheme);
  const backgroundColor = normalizeDesktopHexColor(candidate.window?.backgroundColor);
  const symbolColor = normalizeDesktopHexColor(candidate.window?.symbolColor);
  if (
    Object.prototype.hasOwnProperty.call(candidate, 'semantic')
    || (source !== 'system' && source !== 'light' && source !== 'dark')
    || (resolvedTheme !== 'light' && resolvedTheme !== 'dark')
    || (source !== 'system' && source !== resolvedTheme)
    || !isDesktopShellThemeSelection(shellThemes)
    || activeShellTheme !== shellThemes[resolvedTheme]
    || !backgroundColor
    || !symbolColor
  ) {
    return null;
  }

  return {
    source,
    resolvedTheme,
    shellThemes: normalizeDesktopShellThemeSelection(shellThemes),
    activeShellTheme,
    window: {
      backgroundColor,
      symbolColor,
    },
  };
}
