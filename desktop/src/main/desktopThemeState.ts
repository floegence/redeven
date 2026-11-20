import type { BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { containsLegacyTheme, customShellPreset, putCustomShellTheme, withoutCustomTheme } from '../shared/customShellThemes';

import {
  desktopSemanticPaletteForShellTheme,
  desktopWindowThemeSnapshotForShellTheme,
} from './desktopTheme';
import type { DesktopStateStore } from './desktopStateStore';
import { applyDesktopWindowTheme } from './windowChrome';
import {
  DESKTOP_SHELL_THEME_SELECTION_STATE_KEY,
  DESKTOP_THEME_SOURCE_STATE_KEY,
  isDesktopShellThemePresetForMode,
  normalizeDesktopShellThemeSelection,
  normalizeDesktopThemeSource,
  sameDesktopThemeSnapshot,
  type DesktopDarkShellThemePreset,
  type DesktopLightShellThemePreset,
  type DesktopResolvedTheme,
  type DesktopShellThemeSelection,
  type DesktopThemeSnapshot,
  type DesktopThemeSource,
} from '../shared/desktopTheme';
import {
  DESKTOP_THEME_UPDATED_CHANNEL,
  desktopRendererThemeSnapshot,
} from '../shared/desktopThemeIPC';

interface DesktopThemeNativeThemeLike {
  shouldUseDarkColors: boolean;
  themeSource: string;
  on: (event: 'updated', listener: () => void) => void;
  off: (event: 'updated', listener: () => void) => void;
}

function resolveDesktopThemeSnapshot(
  source: DesktopThemeSource,
  shellThemes: DesktopShellThemeSelection,
  nativeTheme: DesktopThemeNativeThemeLike,
): DesktopThemeSnapshot {
  const resolvedTheme: DesktopResolvedTheme = source === 'system'
    ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
    : source;
  const activeShellTheme = shellThemes[resolvedTheme];
  const custom = customShellPreset(shellThemes.custom, activeShellTheme);

  return {
    source,
    resolvedTheme,
    shellThemes,
    activeShellTheme,
    window: desktopWindowThemeSnapshotForShellTheme(activeShellTheme, custom),
    semantic: desktopSemanticPaletteForShellTheme(activeShellTheme, custom),
  };
}

export class DesktopThemeState {
  private initialized = false;
  private source: DesktopThemeSource = 'system';
  private shellThemes: DesktopShellThemeSelection = normalizeDesktopShellThemeSelection(null);
  private snapshot: DesktopThemeSnapshot;
  private readonly windows = new Set<BrowserWindow>();
  private readonly projections = new WeakMap<BrowserWindow,{source: DesktopThemeSource; selection:DesktopShellThemeSelection}>();

  private readonly handleNativeThemeUpdated = () => {
    if (this.refreshSnapshot()) {
      this.broadcastSnapshot();
    } else {
      for (const win of this.windows) if (this.projections.get(win)?.source === 'system') this.applySnapshotToWindow(win);
    }
  };

  constructor(
    private readonly store: Pick<DesktopStateStore, 'getRendererItem' | 'setRendererItem'>,
    private readonly nativeTheme: DesktopThemeNativeThemeLike,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly onSnapshotChanged?: (snapshot: DesktopThemeSnapshot) => void,
  ) {
    this.snapshot = resolveDesktopThemeSnapshot('system', this.shellThemes, this.nativeTheme);
  }

  initialize(): DesktopThemeSnapshot {
    if (this.initialized) {
      return this.snapshot;
    }

    this.source = normalizeDesktopThemeSource(this.store.getRendererItem(DESKTOP_THEME_SOURCE_STATE_KEY), 'system');
    const stored = this.store.getRendererItem(DESKTOP_SHELL_THEME_SELECTION_STATE_KEY);
    this.shellThemes = normalizeDesktopShellThemeSelection(stored);
    if (stored && this.shellThemes.custom?.length && containsLegacyTheme(JSON.parse(stored).custom)) {
      this.store.setRendererItem(DESKTOP_SHELL_THEME_SELECTION_STATE_KEY, JSON.stringify(this.shellThemes));
    }
    this.nativeTheme.themeSource = 'system';
    this.snapshot = resolveDesktopThemeSnapshot(this.source, this.shellThemes, this.nativeTheme);
    this.nativeTheme.on('updated', this.handleNativeThemeUpdated);
    this.initialized = true;
    return this.snapshot;
  }

  dispose(): void {
    if (!this.initialized) {
      return;
    }
    this.nativeTheme.off('updated', this.handleNativeThemeUpdated);
    this.initialized = false;
  }

  getSnapshot(): DesktopThemeSnapshot {
    return this.initialize();
  }

  windowSnapshot(win:BrowserWindow|null): DesktopThemeSnapshot {
    const projection = win && this.projections.get(win);
    return projection ? resolveDesktopThemeSnapshot(projection.source,projection.selection,this.nativeTheme) : this.getSnapshot();
  }

  projectEnvironment(win:BrowserWindow, source:unknown, selection:unknown) {
    this.projections.set(win,{source:normalizeDesktopThemeSource(source,'system'),selection:normalizeDesktopShellThemeSelection(selection)});
    this.applySnapshotToWindow(win);
    return this.windowSnapshot(win);
  }

  setSource(nextSource: unknown): DesktopThemeSnapshot {
    this.initialize();

    const normalized = normalizeDesktopThemeSource(nextSource, this.source);
    if (normalized === this.source) {
      return this.snapshot;
    }

    this.store.setRendererItem(DESKTOP_THEME_SOURCE_STATE_KEY, normalized);
    this.source = normalized;
    this.refreshSnapshot();
    this.broadcastSnapshot();
    return this.snapshot;
  }

  setShellTheme(mode: unknown, presetName: unknown): DesktopThemeSnapshot {
    this.initialize();

    if ((mode !== 'light' && mode !== 'dark')
      || !isDesktopShellThemePresetForMode(presetName, mode, this.shellThemes.custom)) {
      return this.snapshot;
    }

    if (this.shellThemes[mode] === presetName) {
      return this.snapshot;
    }

    const nextSelection = mode === 'light'
      ? {
          ...this.shellThemes,
          light: presetName as DesktopLightShellThemePreset,
        }
      : {
          ...this.shellThemes,
          dark: presetName as DesktopDarkShellThemePreset,
        };
    return this.commitSelection(nextSelection);
  }

  saveCustomTheme(document: unknown, existingID?: string): DesktopThemeSnapshot {
    this.initialize();
    const { entry, entries, mode } = putCustomShellTheme(this.shellThemes.custom ?? [], document, randomUUID, existingID);
    return this.commitSelection({ ...this.shellThemes, custom: entries, [mode]: entry.id });
  }

  removeCustomTheme(id: string): DesktopThemeSnapshot {
    this.initialize();
    const custom = withoutCustomTheme(this.shellThemes.custom ?? [], id);
    return this.commitSelection(normalizeDesktopShellThemeSelection({ ...this.shellThemes, custom }));
  }

  private commitSelection(nextSelection: DesktopShellThemeSelection): DesktopThemeSnapshot {
    this.store.setRendererItem(
      DESKTOP_SHELL_THEME_SELECTION_STATE_KEY,
      JSON.stringify(nextSelection),
    );
    this.shellThemes = nextSelection;
    this.refreshSnapshot();
    this.broadcastSnapshot();
    return this.snapshot;
  }

  registerWindow(win: BrowserWindow): void {
    this.initialize();
    this.windows.add(win);
    this.applySnapshotToWindow(win);
    win.on('closed', () => {
      this.windows.delete(win);
    });
  }

  private refreshSnapshot(): boolean {
    const next = resolveDesktopThemeSnapshot(this.source, this.shellThemes, this.nativeTheme);
    if (sameDesktopThemeSnapshot(this.snapshot, next)) {
      return false;
    }
    this.snapshot = next;
    return true;
  }

  private applySnapshotToWindow(win: BrowserWindow): void {
    if (win.isDestroyed()) {
      return;
    }
    const snapshot = this.windowSnapshot(win);
    applyDesktopWindowTheme(win, snapshot.window, this.platform);
    win.webContents.send(
      DESKTOP_THEME_UPDATED_CHANNEL,
      desktopRendererThemeSnapshot(snapshot),
    );
  }

  private broadcastSnapshot(): void {
    for (const win of Array.from(this.windows)) {
      if (win.isDestroyed()) {
        this.windows.delete(win);
        continue;
      }
      this.applySnapshotToWindow(win);
    }
    this.onSnapshotChanged?.(this.snapshot);
  }
}
