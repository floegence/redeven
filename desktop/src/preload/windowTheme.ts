/// <reference lib="dom" />

import { contextBridge, ipcRenderer } from 'electron';
import { installedFeatures } from '../shared/appearanceFields';
import { desktopWindowThemeSnapshotForResolvedTheme } from '../main/desktopTheme';

import {
  DESKTOP_THEME_GET_SNAPSHOT_CHANNEL,
  DESKTOP_THEME_SET_SHELL_THEME_CHANNEL,
  DESKTOP_THEME_SET_SOURCE_CHANNEL,
  DESKTOP_THEME_UPDATED_CHANNEL,
  DESKTOP_THEME_PROJECT_ENVIRONMENT_CHANNEL,
  DESKTOP_THEME_SAVE_CUSTOM_CHANNEL,
  DESKTOP_THEME_REMOVE_CUSTOM_CHANNEL,
  normalizeDesktopThemeSnapshot,
} from '../shared/desktopThemeIPC';
import {
  DESKTOP_SHELL_THEME_DEFAULTS,
  normalizeDesktopThemeSource,
  sameDesktopRendererThemeSnapshot,
  type DesktopRendererThemeSnapshot,
  type DesktopResolvedTheme,
  type DesktopShellThemePreset,
  type DesktopThemeSource,
} from '../shared/desktopTheme';
import {
  buildDesktopWindowChromeStyleText,
  DESKTOP_WINDOW_CHROME_STYLE_ID,
  normalizeDesktopWindowChromeSnapshot,
  type DesktopWindowChromeSnapshot,
} from '../shared/windowChromeContract';
import {
  resolveDesktopWindowChromeSnapshot,
} from '../shared/windowChromePlatform';
import {
  DESKTOP_WINDOW_CHROME_GET_SNAPSHOT_CHANNEL,
  DESKTOP_WINDOW_CHROME_UPDATED_CHANNEL,
} from '../shared/windowChromeIPC';

declare global {
  interface Window {
    redevenDesktopTheme?: DesktopThemeBridge;
    redevenDesktopWindowChrome?: DesktopWindowChromeBridge;
  }
}

export interface DesktopThemeBridge {
  projectEnvironment: (source:DesktopThemeSource, selection:DesktopRendererThemeSnapshot['shellThemes']) => Promise<DesktopRendererThemeSnapshot>;
  removeCustomTheme: (id: string) => Promise<DesktopRendererThemeSnapshot>;
  saveCustomTheme: (document: unknown, existingID?: string) => Promise<DesktopRendererThemeSnapshot>;
  getSnapshot: () => DesktopRendererThemeSnapshot;
  setSource: (source: DesktopThemeSource) => Promise<DesktopRendererThemeSnapshot>;
  setShellTheme: (
    mode: DesktopResolvedTheme,
    presetName: DesktopShellThemePreset,
  ) => Promise<DesktopRendererThemeSnapshot>;
  subscribe: (listener: (snapshot: DesktopRendererThemeSnapshot) => void) => () => void;
}

export interface DesktopWindowChromeBridge {
  getSnapshot: () => DesktopWindowChromeSnapshot;
  subscribe: (listener: (snapshot: DesktopWindowChromeSnapshot) => void) => () => void;
}

const listeners = new Set<(snapshot: DesktopRendererThemeSnapshot) => void>();
const windowChromeListeners = new Set<(snapshot: DesktopWindowChromeSnapshot) => void>();
let currentSnapshot = readDesktopThemeSnapshot();
let currentWindowChromeSnapshot = readDesktopWindowChromeSnapshot();

function fallbackDesktopThemeSnapshot(): DesktopRendererThemeSnapshot {
  return {
    source: 'system',
    resolvedTheme: 'light',
    shellThemes: { ...DESKTOP_SHELL_THEME_DEFAULTS },
    activeShellTheme: DESKTOP_SHELL_THEME_DEFAULTS.light,
    window: desktopWindowThemeSnapshotForResolvedTheme('light'),
  };
}

function readDesktopThemeSnapshot(): DesktopRendererThemeSnapshot {
  const snapshot = normalizeDesktopThemeSnapshot(ipcRenderer.sendSync(DESKTOP_THEME_GET_SNAPSHOT_CHANNEL));
  return snapshot ?? fallbackDesktopThemeSnapshot();
}

function readDesktopWindowChromeSnapshot(): DesktopWindowChromeSnapshot {
  const snapshot = normalizeDesktopWindowChromeSnapshot(ipcRenderer.sendSync(DESKTOP_WINDOW_CHROME_GET_SNAPSHOT_CHANNEL));
  return snapshot ?? resolveDesktopWindowChromeSnapshot(process.platform);
}

function applyDesktopThemeToDocument(snapshot: DesktopRendererThemeSnapshot): void {
  const root = document.documentElement;
  if (!root) {
    return;
  }
  root.classList.remove('light', 'dark');
  root.classList.add(snapshot.resolvedTheme);
  root.style.colorScheme = snapshot.resolvedTheme;
  root.dataset.floeShellTheme = snapshot.activeShellTheme;
  root.dataset.floeThemeFeatures = installedFeatures(snapshot.activeShellTheme, snapshot.shellThemes.custom).join(' ');
}

function applyDesktopDocumentFallbackColors(snapshot: DesktopRendererThemeSnapshot): void {
  const root = document.documentElement;
  if (!root) {
    return;
  }

  const background = `var(--background, ${snapshot.window.backgroundColor})`;
  const foreground = `var(--foreground, ${snapshot.window.symbolColor})`;
  root.style.setProperty('--redeven-desktop-native-window-background', snapshot.window.backgroundColor);
  root.style.setProperty('--redeven-desktop-native-window-symbol-color', snapshot.window.symbolColor);
  root.style.backgroundColor = background;
  root.style.color = foreground;

  if (document.body) {
    document.body.style.backgroundColor = background;
    document.body.style.color = foreground;
  }
}

function applyDesktopWindowChromeToDocument(snapshot: DesktopWindowChromeSnapshot): void {
  const root = document.documentElement;
  if (!root) {
    return;
  }
  root.dataset.redevenDesktopWindowChromeMode = snapshot.mode;
  root.dataset.redevenDesktopWindowControlsSide = snapshot.controlsSide;
}

function ensureWindowChromeStyle(snapshot: DesktopWindowChromeSnapshot): void {
  if (!document.head) {
    return;
  }
  let style = document.getElementById(DESKTOP_WINDOW_CHROME_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = DESKTOP_WINDOW_CHROME_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = buildDesktopWindowChromeStyleText(snapshot);
}

function syncCurrentDocument(snapshot: DesktopRendererThemeSnapshot, windowChromeSnapshot: DesktopWindowChromeSnapshot): void {
  applyDesktopThemeToDocument(snapshot);
  applyDesktopDocumentFallbackColors(snapshot);
  applyDesktopWindowChromeToDocument(windowChromeSnapshot);
  ensureWindowChromeStyle(windowChromeSnapshot);
}

function updateDesktopThemeSnapshot(snapshot: DesktopRendererThemeSnapshot): DesktopRendererThemeSnapshot {
  if (sameDesktopRendererThemeSnapshot(currentSnapshot, snapshot)) {
    return currentSnapshot;
  }
  currentSnapshot = snapshot;
  syncCurrentDocument(snapshot, currentWindowChromeSnapshot);
  for (const listener of Array.from(listeners)) {
    listener(snapshot);
  }
  return currentSnapshot;
}

function updateDesktopWindowChromeSnapshot(snapshot: DesktopWindowChromeSnapshot): DesktopWindowChromeSnapshot {
  currentWindowChromeSnapshot = snapshot;
  syncCurrentDocument(currentSnapshot, snapshot);
  for (const listener of Array.from(windowChromeListeners)) {
    listener(snapshot);
  }
  return currentWindowChromeSnapshot;
}

async function requestDesktopThemeUpdate(channel: string, ...args: unknown[]): Promise<DesktopRendererThemeSnapshot> {
  const before = currentSnapshot;
  const next = normalizeDesktopThemeSnapshot(await ipcRenderer.invoke(channel, ...args));
  if (!next) throw new Error('Invalid Desktop theme response');
  // Broadcasts are authoritative. A delayed reply must not undo a newer
  // selection from this window, another window, or the operating system.
  return currentSnapshot === before ? updateDesktopThemeSnapshot(next) : currentSnapshot;
}

function setDesktopThemeSource(source: unknown): Promise<DesktopRendererThemeSnapshot> {
  return requestDesktopThemeUpdate(
    DESKTOP_THEME_SET_SOURCE_CHANNEL,
    normalizeDesktopThemeSource(source, currentSnapshot.source),
  );
}

function setDesktopShellTheme(
  mode: DesktopResolvedTheme,
  presetName: DesktopShellThemePreset,
): Promise<DesktopRendererThemeSnapshot> {
  return requestDesktopThemeUpdate(DESKTOP_THEME_SET_SHELL_THEME_CHANNEL, mode, presetName);
}

function installDesktopThemeEventBridge(): void {
  ipcRenderer.on(DESKTOP_THEME_UPDATED_CHANNEL, (_event, payload) => {
    const snapshot = normalizeDesktopThemeSnapshot(payload);
    if (!snapshot) {
      return;
    }
    updateDesktopThemeSnapshot(snapshot);
  });

  ipcRenderer.on(DESKTOP_WINDOW_CHROME_UPDATED_CHANNEL, (_event, payload) => {
    const snapshot = normalizeDesktopWindowChromeSnapshot(payload);
    if (!snapshot) {
      return;
    }
    updateDesktopWindowChromeSnapshot(snapshot);
  });

  syncCurrentDocument(currentSnapshot, currentWindowChromeSnapshot);
  document.addEventListener('readystatechange', () => {
    syncCurrentDocument(currentSnapshot, currentWindowChromeSnapshot);
  });
  window.addEventListener('DOMContentLoaded', () => {
    syncCurrentDocument(currentSnapshot, currentWindowChromeSnapshot);
  }, { once: true });
}

export function bootstrapDesktopThemeBridge(): void {
  installDesktopThemeEventBridge();

  const bridge: DesktopThemeBridge = {
    getSnapshot: () => currentSnapshot,
    projectEnvironment: (source,selection) => requestDesktopThemeUpdate(DESKTOP_THEME_PROJECT_ENVIRONMENT_CHANNEL,source,selection),
    saveCustomTheme: (document, existingID) => requestDesktopThemeUpdate(DESKTOP_THEME_SAVE_CUSTOM_CHANNEL, document, existingID),
    removeCustomTheme: id => requestDesktopThemeUpdate(DESKTOP_THEME_REMOVE_CUSTOM_CHANNEL, id),
    setSource: (source) => setDesktopThemeSource(source),
    setShellTheme: (mode, presetName) => setDesktopShellTheme(mode, presetName),
    subscribe: (listener) => {
      if (typeof listener !== 'function') {
        return () => undefined;
      }
      listeners.add(listener);
      listener(currentSnapshot);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  contextBridge.exposeInMainWorld('redevenDesktopTheme', bridge);
  contextBridge.exposeInMainWorld('redevenDesktopWindowChrome', {
    getSnapshot: () => currentWindowChromeSnapshot,
    subscribe: (listener) => {
      if (typeof listener !== 'function') {
        return () => undefined;
      }
      windowChromeListeners.add(listener);
      listener(currentWindowChromeSnapshot);
      return () => {
        windowChromeListeners.delete(listener);
      };
    },
  } satisfies DesktopWindowChromeBridge);
}
