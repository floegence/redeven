import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { appearanceCacheKey, DesktopThemeState, type AppearanceRequest, type AppearanceUpdate } from './desktopThemeState';
import { DESKTOP_SHELL_THEME_SELECTION_STATE_KEY, DESKTOP_THEME_SOURCE_STATE_KEY } from '../shared/desktopTheme';
import { DESKTOP_THEME_UPDATED_CHANNEL, desktopRendererThemeSnapshot } from '../shared/desktopThemeIPC';

const defaults:AppearanceUpdate['value'] = {source:'system',light:'mist',dark:'forest',library:[]};

function fixture(initial?:AppearanceUpdate['value']) {
  let entry = initial && {revision:1,value:initial};
  const owner = {};
  const items = new Map<string,string>();
  const store = {getRendererItem:(key:string) => items.get(key) ?? null, setRendererItem:(key:string,value:string) => { items.set(key,value); }};
  const request = vi.fn<AppearanceRequest>(async (update, expected) => {
    if (update) {
      expect(expected).toBe(owner);
      if (update.revision !== (entry?.revision ?? 0)) throw new Error('Conflict');
      entry = {revision:update.revision+1,value:update.value};
    }
    return {entry,owner};
  });
  const native = Object.assign(new EventEmitter(),{shouldUseDarkColors:false,themeSource:'system'});
  const open = () => new DesktopThemeState(store,native,'linux',undefined,request);
  return {open,items,native,request,entry:() => entry,external:(value:AppearanceUpdate['value']) => { entry = {revision:(entry?.revision ?? 0)+1,value}; }};
}

function windowFixture() {
  return Object.assign(new EventEmitter(), {isDestroyed:() => false,setBackgroundColor:vi.fn(),setTitleBarOverlay:vi.fn(),webContents:{send:vi.fn()}});
}

describe('Desktop local Runtime appearance', () => {
  it('uses the Runtime over legacy Desktop state and broadcasts the same palette to every window',async () => {
    const local = fixture(defaults);
    local.items.set(DESKTOP_THEME_SOURCE_STATE_KEY,'dark');
    const state = local.open();
    const windows = [windowFixture(),windowFixture()];
    for (const win of windows) state.registerWindow(win as never);
    await state.refresh();
    expect(local.request).toHaveBeenCalledTimes(1);
    expect(state.getSnapshot().activeShellTheme).toBe('mist');
    local.native.shouldUseDarkColors = true;
    local.native.emit('updated');
    expect(state.getSnapshot().activeShellTheme).toBe('forest');
    for (const win of windows) {
      expect(win.setBackgroundColor).toHaveBeenLastCalledWith('#0b1a17');
      expect(win.webContents.send).toHaveBeenLastCalledWith(DESKTOP_THEME_UPDATED_CHANNEL,desktopRendererThemeSnapshot(state.getSnapshot()));
    }
    await state.setSource('light');
    expect(local.entry()?.value).toEqual({...defaults,source:'light'});
    expect(local.items.get(DESKTOP_THEME_SOURCE_STATE_KEY)).toBe('dark');
    expect(local.open().getSnapshot()).toEqual(state.getSnapshot());
  });

  it('seeds an absent record once, upgrading legacy documents without changing their identity or original bytes',async () => {
    const local = fixture();
    const id = 'custom-91234567-1234-4123-8123-123456789abc';
    const legacy = JSON.stringify({version:1,light:id,dark:'forest',custom:[{id,document:{version:1,base:'mist',name:'Legacy',colors:{}}}]});
    local.items.set(DESKTOP_SHELL_THEME_SELECTION_STATE_KEY,legacy);
    const state = local.open();
    await state.refresh();
    expect(local.entry()).toMatchObject({revision:1,value:{light:id,library:[{id,document:{version:2,mode:'light'}}]}});
    await local.open().refresh();
    expect(local.entry()?.revision).toBe(1);
    expect(local.items.get(DESKTOP_SHELL_THEME_SELECTION_STATE_KEY)).toBe(legacy);
  });

  it('validates edits, keeps unused documents, and atomically restores only the deleted mode',async () => {
    const local = fixture(defaults), state = local.open();
    await state.refresh();
    const document = {version:1,base:'mist',name:'Sea Glass',colors:{'--background':'#f0faf7'}};
    const first = await state.saveCustomTheme(document);
    expect(first.window.backgroundColor).toBe('#f0faf7');
    const second = await state.saveCustomTheme(document);
    expect(second.activeShellTheme).not.toBe(first.activeShellTheme);
    expect(local.entry()?.value.library).toHaveLength(2);
    await state.setShellTheme('light',first.activeShellTheme);
    const before = local.entry();
    await expect(state.setShellTheme('dark',first.activeShellTheme)).rejects.toThrow();
    await expect(state.saveCustomTheme({...document,colors:{'--unknown':'red'}},first.activeShellTheme)).rejects.toThrow();
    expect(local.entry()).toBe(before);
    await state.removeCustomTheme(first.activeShellTheme);
    expect(local.entry()?.value).toMatchObject({source:'system',light:'classic-light',dark:'forest',library:[{id:second.activeShellTheme}]});
    await expect(state.removeCustomTheme(first.activeShellTheme)).rejects.toThrow();
  });

  it('rejects stale or unconfirmed writes and only reads back after a conflict or lost reply',async () => {
    const local = fixture(defaults), state = local.open();
    await state.refresh();
    local.external({...defaults,source:'dark'});
    await expect(state.setShellTheme('light','classic-light')).rejects.toThrow('Conflict');
    expect(state.getSnapshot()).toMatchObject({source:'dark',shellThemes:{light:'mist'}});
    const prior = state.getSnapshot();
    local.request.mockRejectedValueOnce(new Error('Disconnected')).mockRejectedValueOnce(new Error('Offline'));
    await expect(state.setSource('light')).rejects.toThrow('Disconnected');
    expect(state.getSnapshot()).toBe(prior);
    expect(JSON.parse(local.items.get(appearanceCacheKey)!)).toMatchObject({source:'dark'});
    const restart = local.open();
    expect(restart.getSnapshot()).toEqual(prior);
    await expect(restart.setSource('light')).rejects.toThrow('unavailable');
    const calls = local.request.mock.calls.length;
    await restart.refresh();
    expect(local.request.mock.calls.slice(calls)).toEqual([[]]);
  });
});
