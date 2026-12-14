// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_SHELL_THEME_DEFAULTS } from '../shared/desktopTheme';
import { desktopWindowThemeSnapshotForShellTheme } from '../main/desktopTheme';
import { resolveDesktopWindowChromeSnapshot } from '../shared/windowChromePlatform';
import { HOST_APPLICATION_WINDOW_ACTION_CHANNEL as actionChannel, HOST_APPLICATION_WINDOW_STATE_CHANNEL as stateChannel } from '../shared/hostApplicationWindowIPC';
const mocks = vi.hoisted(() => ({expose:vi.fn(), send:vi.fn(), on:vi.fn(), remove:vi.fn()}));
vi.mock('electron', () => ({contextBridge:{exposeInMainWorld:mocks.expose}, ipcRenderer:{send:mocks.send, on:mocks.on, removeListener:mocks.remove}}));
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); vi.stubGlobal('process', {...process, isMainFrame:true}); history.replaceState(null, '', '/pf/owned/_redeven_host_app/'); });
afterEach(() => vi.unstubAllGlobals());

describe('host application presentation preload', () => {
  it('exposes a bounded control surface and sanitized native state', async () => {
    await import('./hostApplicationWindow');
    expect(mocks.expose).toHaveBeenCalledOnce();
    expect(mocks.expose.mock.calls[0][0]).toBe('redevenHostApplicationWindow');
    const api = mocks.expose.mock.calls[0][1];
    expect(Object.keys(api).sort()).toEqual(['request', 'subscribe']);
    mocks.send.mockClear(); api.request('execute'); expect(mocks.send).not.toHaveBeenCalled();
    api.request('close'); expect(mocks.send).toHaveBeenLastCalledWith(actionChannel, 'close');
    const listener = vi.fn(); const dispose = api.subscribe(listener);
    expect(mocks.send).toHaveBeenLastCalledWith(actionChannel, 'state');
    const receive = mocks.on.mock.calls.at(-1)![1];
    receive({}, {maximized:'true', minimized:false, fullscreen:false}); expect(listener).not.toHaveBeenCalled();
    receive({}, {maximized:true, minimized:false, fullscreen:false, secret:'not a presentation field'});
    expect(listener).toHaveBeenLastCalledWith({maximized:true, minimized:false, fullscreen:false});
    dispose(); expect(mocks.remove).toHaveBeenCalledWith(stateChannel, receive);
  });
  it('reserves native controls without exposing a shell or a chrome mutation API', async () => {
    await import('./hostApplicationWindow');
    expect(document.documentElement.dataset.redevenHostApplicationChrome).toBe('true');
    const receive = mocks.on.mock.calls[0][1];
    receive({}, {maximized:true, minimized:false, fullscreen:true, chrome:resolveDesktopWindowChromeSnapshot('darwin', {fullScreen:true})});
    expect(document.documentElement.style.getPropertyValue('--redeven-desktop-titlebar-start-inset')).toBe('16px');
    receive({}, {maximized:false, minimized:false, fullscreen:false, chrome:resolveDesktopWindowChromeSnapshot('win32')});
    expect(document.documentElement.style.getPropertyValue('--redeven-desktop-titlebar-end-inset')).toBe('144px');
  });
  it('updates the explicit theme and locale without exposing preferences or arbitrary palettes', async () => {
    await import('./hostApplicationWindow');
    const receive = mocks.on.mock.calls[0][1];
    const theme = { source:'dark', resolvedTheme:'dark', shellThemes:{...DESKTOP_SHELL_THEME_DEFAULTS, dark:'forest'}, activeShellTheme:'forest', window:desktopWindowThemeSnapshotForShellTheme('forest') };
    receive({}, {maximized:false, minimized:false, fullscreen:false, theme, locale:'zh-CN'});
    expect(document.documentElement.dataset.floeShellTheme).toBe('forest');
    expect(document.documentElement.lang).toBe('zh-CN');
    receive({}, {maximized:false, minimized:false, fullscreen:false, theme:{...theme, semantic:{background:'red'}}, locale:'xx-invalid'});
    expect(document.documentElement.dataset.floeShellTheme).toBe('forest');
    expect(document.documentElement.lang).toBe('zh-CN');
    const id = 'custom-88da97f7-2b46-4cbf-b066-942c08b3ffb0';
    const custom = [{ id, document: { version: 1, name: 'Harbor', base: 'forest', colors: { '--ring': '#84bb99' } } }];
    receive({}, { maximized: false, minimized: false, fullscreen: false, theme: { ...theme, activeShellTheme: id, shellThemes: { ...theme.shellThemes, dark: id, custom } } });
    expect(document.documentElement.dataset.floeShellTheme).toBe(id);
    expect(document.documentElement.style.getPropertyValue('--ring')).toBe('#84bb99');
    receive({}, {maximized:false, minimized:false, fullscreen:false, theme:{...theme, activeShellTheme:'dracula', shellThemes:{...DESKTOP_SHELL_THEME_DEFAULTS, dark:'dracula'}}, locale:'de-DE'});
    expect(document.documentElement.dataset.floeShellTheme).toBe('dracula');
    expect(document.documentElement.style.getPropertyValue('--ring')).not.toBe('#84bb99');
    expect(document.documentElement.lang).toBe('de-DE');
    expect(Object.keys(mocks.expose.mock.calls[0][1]).sort()).toEqual(['request', 'subscribe']);
  });
  it('replaces mode and capabilities together when native appearance changes', async () => {
    await import('./hostApplicationWindow');
    const receive = mocks.on.mock.calls[0][1];
    const root = document.documentElement;
    for (const mode of ['light', 'dark'] as const) {
      for (const name of [`hc-${mode}`, DESKTOP_SHELL_THEME_DEFAULTS[mode]]) {
        const theme = {
          source: mode, resolvedTheme: mode, activeShellTheme: name,
          shellThemes: { ...DESKTOP_SHELL_THEME_DEFAULTS, [mode]: name },
          window: desktopWindowThemeSnapshotForShellTheme(name),
        };
        receive({}, { maximized: false, minimized: false, fullscreen: false, theme });
        expect(root.dataset.floeShellTheme).toBe(name);
        expect(root.dataset.floeThemeFeatures).toBe(name === `hc-${mode}` ? 'high-contrast' : '');
        expect(root.classList.contains(mode)).toBe(true);
        expect(root.classList.contains(mode === 'dark' ? 'light' : 'dark')).toBe(false);
        expect(root.style.colorScheme).toBe(mode);
      }
    }
  });
  it('does not expose controls to the Xpra document or any child frame', async () => {
    history.replaceState(null, '', '/pf/owned/index.html');
    await import('./hostApplicationWindow'); expect(mocks.expose).not.toHaveBeenCalled();
    vi.resetModules(); history.replaceState(null, '', '/pf/owned/_redeven_host_app/');
    vi.stubGlobal('process', {...process, isMainFrame:false});
    await import('./hostApplicationWindow'); expect(mocks.expose).not.toHaveBeenCalled();
  });
});
