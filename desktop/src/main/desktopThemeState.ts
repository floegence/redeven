import type { BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { AppearanceError, type AppearanceChoice } from '../shared/appearanceChoice';
import { customShellPreset, putCustomShellTheme, withoutCustomTheme, type ThemeLibrary } from '../shared/customShellThemes';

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
  isDesktopShellThemeSelection,
  normalizeDesktopShellThemeSelection,
  normalizeDesktopThemeSource,
  sameDesktopThemeSnapshot,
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

export const appearanceCacheKey = 'desktop:confirmed-appearance';
export function isProtectedAppearanceKey(key:string) {
  return key === appearanceCacheKey || key === DESKTOP_THEME_SOURCE_STATE_KEY || key === DESKTOP_SHELL_THEME_SELECTION_STATE_KEY;
}
export type Appearance = {source:DesktopThemeSource; light:string; dark:string; library:ThemeLibrary};
type Mutation = {value:Appearance} | {selection:AppearanceChoice};
export type AppearanceUpdate = {section:'shell'; revision:number} & Mutation;
type Entry = {revision:number; value:Appearance};
export type AppearanceRequest = (update?:AppearanceUpdate, expectedOwner?:object) => Promise<{owner:object; entry?:Entry}>;

function selectionFor(value:Appearance) {
  const selection = {version:1,light:value.light,dark:value.dark,custom:value.library};
  if (!Array.isArray(value.library) || !isDesktopShellThemeSelection(selection) || normalizeDesktopThemeSource(value.source) !== value.source) throw new Error('Invalid Runtime appearance');
  return normalizeDesktopShellThemeSelection(selection);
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
  private confirmed?: {owner:object; revision:number};
  private reading?: Promise<void>;
  private writing = false;
  private seed?: Appearance;

  private readonly handleNativeThemeUpdated = () => {
    if (this.refreshSnapshot()) {
      this.broadcastSnapshot();
    }
  };

  constructor(
    private readonly store: Pick<DesktopStateStore, 'getRendererItem' | 'setRendererItem'>,
    private readonly nativeTheme: DesktopThemeNativeThemeLike,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly onSnapshotChanged?: (snapshot: DesktopThemeSnapshot) => void,
    private readonly request?: AppearanceRequest,
  ) {
    this.snapshot = resolveDesktopThemeSnapshot('system', this.shellThemes, this.nativeTheme);
  }

  initialize(): DesktopThemeSnapshot {
    if (this.initialized) {
      return this.snapshot;
    }

    const cache = this.store.getRendererItem(appearanceCacheKey);
    if (cache) {
      try {
        const value: Appearance = JSON.parse(cache);
        this.shellThemes = selectionFor(value);
        this.source = value.source;
      } catch { /* The Runtime will restore the presentation cache. */ }
    } else {
      const stored = this.store.getRendererItem(DESKTOP_SHELL_THEME_SELECTION_STATE_KEY);
      const source = this.store.getRendererItem(DESKTOP_THEME_SOURCE_STATE_KEY);
      if (stored || source) {
        try {
          this.shellThemes = normalizeDesktopShellThemeSelection(stored);
          this.source = normalizeDesktopThemeSource(source, 'system');
          this.seed = this.appearance();
        } catch (error) { console.warn('Legacy Desktop appearance could not be read',error); }
      }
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

  private appearance():Appearance {
    return {source:this.source, light:this.shellThemes.light, dark:this.shellThemes.dark, library:this.shellThemes.custom ?? []};
  }

  private accept(owner:object, entry:Entry) {
    if (!Number.isSafeInteger(entry.revision) || entry.revision < 0) throw new Error('Invalid Runtime appearance revision');
    const selection = selectionFor(entry.value);
    const changedOwner = !this.confirmed || this.confirmed.owner !== owner || this.confirmed.revision !== entry.revision;
    this.confirmed = {owner,revision:entry.revision};
    this.source = entry.value.source;
    this.shellThemes = selection;
    if (this.refreshSnapshot()) this.broadcastSnapshot();
    if (changedOwner) {
      try { this.store.setRendererItem(appearanceCacheKey,JSON.stringify(entry.value)); }
      catch (error) { console.warn('Desktop appearance cache unavailable', error); }
    }
  }

  refresh():Promise<void> {
    this.initialize();
    if (this.reading) return this.reading;
    if (this.writing || !this.request) return Promise.resolve();
    this.reading = this.readRuntime().catch(error => { this.confirmed = undefined; throw error; })
      .finally(() => { this.reading = undefined; });
    return this.reading;
  }

  private async readRuntime(expectedOwner?:object) {
    const request = this.request!;
    const result = await request(undefined,expectedOwner);
    if (expectedOwner && result.owner !== expectedOwner) throw new AppearanceError('changed');
    const owner = result.owner;
    let entry = result.entry;
    const seed = this.seed;
    this.seed = undefined;
    if (!entry && seed) {
      const saved = await request({section:'shell',revision:0,value:seed},owner);
      if (saved.owner !== owner || saved.entry?.revision !== 1) throw new Error('Missing migration confirmation');
      entry = saved.entry;
    }
    const {light,dark} = normalizeDesktopShellThemeSelection(null);
    this.accept(owner,entry ?? {revision:0,value:{source:'system',light,dark,library:[]}});
  }

  async setSource(source: unknown) {
    if (source !== 'light' && source !== 'dark' && source !== 'system') throw new Error('Invalid theme source');
    return this.commit({selection:{field:'source',name:source}});
  }

  async setShellTheme(mode: unknown, presetName: unknown) {

    if ((mode !== 'light' && mode !== 'dark') || typeof presetName !== 'string') {
      throw new Error('Invalid shell theme');
    }

    return this.commit({selection:{field:mode,name:presetName}});
  }

  async saveCustomTheme(document: unknown, existingID?: string) {
    this.initialize();
    const { entry, entries, mode } = putCustomShellTheme(this.shellThemes.custom ?? [], document, randomUUID, existingID);
    return this.commitSelection({ ...this.shellThemes, custom: entries, [mode]: entry.id });
  }

  async removeCustomTheme(id: string) {
    this.initialize();
    const custom = withoutCustomTheme(this.shellThemes.custom ?? [], id);
    return this.commitSelection(normalizeDesktopShellThemeSelection({ ...this.shellThemes, custom }));
  }

  private commitSelection(selection: DesktopShellThemeSelection) {
    return this.commit({value:{source:this.source,light:selection.light,dark:selection.dark,library:selection.custom ?? []}});
  }

  private async commit(mutation:Mutation) {
    const observed = this.confirmed;
    const choice = 'selection' in mutation ? mutation.selection : undefined;
    if (!this.request || (!observed && !choice)) throw new AppearanceError('unavailable');
    if (this.writing) throw new AppearanceError('changed');
    try {
      if (this.reading) await this.reading;
      else if (!observed) await this.refresh();
    } catch { throw new AppearanceError('unavailable'); }
    const prior = this.confirmed;
    if (!prior) throw new AppearanceError('unavailable');
    if (this.writing || (observed && (observed.owner !== prior.owner || observed.revision !== prior.revision))) throw new AppearanceError('changed');
    if (choice && choice.field !== 'source' && !isDesktopShellThemePresetForMode(choice.name,choice.field,this.shellThemes.custom)) throw new Error('Invalid shell theme');
    if (choice && this.appearance()[choice.field] === choice.name) return this.snapshot;
    this.writing = true;
    try {
      const result = await this.request({section:'shell',revision:prior.revision,...mutation},prior.owner);
      if (result.owner !== prior.owner || result.entry?.revision !== prior.revision+1) throw new Error('Missing Runtime appearance confirmation');
      this.accept(result.owner,result.entry);
      if (choice && result.entry.value[choice.field] !== choice.name) throw new AppearanceError('changed');
      return this.snapshot;
    } catch (error) {
      this.confirmed = undefined;
      try { await this.readRuntime(prior.owner); } catch { /* No same-owner confirmation. */ }
      if (error instanceof AppearanceError) throw error;
      if (choice) {
        if (this.confirmed && this.appearance()[choice.field] === choice.name) return this.snapshot;
        throw new AppearanceError('unconfirmed');
      }
      throw error;
    } finally { this.writing = false; }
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
    const snapshot = this.getSnapshot();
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
