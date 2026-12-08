import { describe, expect, it } from 'vitest';

import {
  DESKTOP_TITLE_BAR_HEIGHT,
  DESKTOP_WINDOW_EDGE_INSET,
  desktopWindowChromeCSSVariables,
  desktopWindowTitleBarInsetCSSValue,
  resolveDesktopWindowChromeConfig,
  resolveDesktopWindowChromeSnapshot,
  usesDesktopWindowThemeOverlay,
} from './windowChromePlatform';

describe('windowChromePlatform', () => {
  it('resolves platform-aware chrome configs for macOS, Windows, and Linux', () => {
    expect(resolveDesktopWindowChromeConfig('darwin')).toEqual({
      mode: 'hidden-inset',
      controlsSide: 'left',
      titleBarHeight: DESKTOP_TITLE_BAR_HEIGHT,
      contentInsetStart: 84,
      contentInsetEnd: 16,
      trafficLightPosition: { x: 14, y: 8 },
    });
    expect(resolveDesktopWindowChromeConfig('darwin', { fullScreen: true })).toEqual({
      mode: 'hidden-inset',
      controlsSide: 'left',
      titleBarHeight: DESKTOP_TITLE_BAR_HEIGHT,
      contentInsetStart: DESKTOP_WINDOW_EDGE_INSET,
      contentInsetEnd: DESKTOP_WINDOW_EDGE_INSET,
      trafficLightPosition: { x: 14, y: 8 },
    });
    expect(resolveDesktopWindowChromeConfig('win32')).toEqual({
      mode: 'overlay',
      controlsSide: 'right',
      titleBarHeight: DESKTOP_TITLE_BAR_HEIGHT,
      contentInsetStart: 16,
      contentInsetEnd: 144,
    });
    expect(resolveDesktopWindowChromeConfig('linux')).toEqual({
      mode: 'overlay',
      controlsSide: 'right',
      titleBarHeight: DESKTOP_TITLE_BAR_HEIGHT,
      contentInsetStart: 16,
      contentInsetEnd: 136,
    });
  });

  it('uses a themed title bar overlay on Windows and Linux, but not on macOS', () => {
    expect(usesDesktopWindowThemeOverlay('darwin')).toBe(false);
    expect(usesDesktopWindowThemeOverlay('win32')).toBe(true);
    expect(usesDesktopWindowThemeOverlay('linux')).toBe(true);
  });

  it('returns a titlebar inset CSS value for every supported desktop platform', () => {
    expect(desktopWindowTitleBarInsetCSSValue('darwin')).toBe('32px');
    expect(desktopWindowTitleBarInsetCSSValue('win32')).toBe('env(titlebar-area-height, 32px)');
    expect(desktopWindowTitleBarInsetCSSValue('linux')).toBe('env(titlebar-area-height, 32px)');
  });

  it('provides reusable renderer CSS variables from the chrome config', () => {
    expect(desktopWindowChromeCSSVariables('darwin')).toEqual({
      '--redeven-desktop-titlebar-height': '32px',
      '--redeven-desktop-titlebar-start-inset': '84px',
      '--redeven-desktop-titlebar-end-inset': '16px',
      '--redeven-desktop-titlebar-balance-inset': '84px',
    });
  });

  it('projects a platform config into a renderer-friendly snapshot', () => {
    expect(resolveDesktopWindowChromeSnapshot('darwin')).toEqual({
      mode: 'hidden-inset',
      controlsSide: 'left',
      titleBarHeight: 32,
      contentInsetStart: 84,
      contentInsetEnd: 16,
    });
    expect(resolveDesktopWindowChromeSnapshot('darwin', { fullScreen: true })).toEqual({
      mode: 'hidden-inset',
      controlsSide: 'left',
      titleBarHeight: 32,
      contentInsetStart: DESKTOP_WINDOW_EDGE_INSET,
      contentInsetEnd: DESKTOP_WINDOW_EDGE_INSET,
    });
  });
});
