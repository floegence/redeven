import { describe, expect, it, vi } from 'vitest';

describe('terminalPreferences defaults', () => {
  it('removes by ID, preserves other selections and verifies persistence even for the last palette', async () => {
    vi.resetModules();
    const api = await import('./terminalPreferences');
    const store = new Map<string, unknown>();
    const save = vi.fn((key: string, value: unknown) => { store.set(key, value); });
    api.ensureTerminalPreferencesInitialized({ key: key => key, load: <T>(key: string, fallback: T) => (store.get(key) ?? fallback) as T, save, debouncedSave: vi.fn(), remove: vi.fn(), clearAll: vi.fn() });
    const { terminalPresetDocument } = await import('./terminalThemeDocument');
    const { TERMINAL_THEME_DEFINITIONS } = await import('@floegence/floeterm-terminal-web/semantic');
    const document = terminalPresetDocument(TERMINAL_THEME_DEFINITIONS[0]);
    const prefs = api.useTerminalPreferences();
    api.installTerminalTheme(document); const first = prefs.userTheme();
    api.installTerminalTheme(document); const second = prefs.userTheme();
    api.removeTerminalTheme(first);
    expect(prefs.userTheme()).toBe(second);
    expect(() => api.removeTerminalTheme('system')).toThrow();
    expect(() => api.removeTerminalTheme(first)).toThrow();
    save.mockImplementationOnce(() => {});
    expect(() => api.removeTerminalTheme(second)).toThrow();
    expect(prefs.customTheme(second)).toEqual(document);
    api.removeTerminalTheme(second);
    expect(prefs.userTheme()).toBe(api.DEFAULT_TERMINAL_THEME);
    expect(prefs.customThemes()).toEqual([]);
    expect(store.get(api.TERMINAL_THEME_PERSIST_KEY)).toBe(api.DEFAULT_TERMINAL_THEME);
  });
  it('saves the selection and palette together, preserves IDs on edit, and rejects invalid imports without writing', async () => {
    vi.resetModules();
    const store = new Map<string,unknown>();
    const persist = {key:(key:string) => key, load:<T>(key:string, fallback:T) => (store.get(key) ?? fallback) as T, save:<T>(key:string,value:T) => { store.set(key,value); }, debouncedSave:vi.fn(), remove:vi.fn(), clearAll:vi.fn()};
    const {terminalPresetDocument} = await import('./terminalThemeDocument');
    const {TERMINAL_THEME_DEFINITIONS} = await import('@floegence/floeterm-terminal-web/semantic');
    const doc = terminalPresetDocument(TERMINAL_THEME_DEFINITIONS[0]);
    const fresh = async () => { const api = await import('./terminalPreferences'); api.ensureTerminalPreferencesInitialized(persist); return api; };
    const api = await fresh(); api.installTerminalTheme(doc);
    const id = api.useTerminalPreferences().userTheme(); api.installTerminalTheme({...doc,name:'Midnight'},id);
    const saved = JSON.stringify(store.get(api.TERMINAL_THEME_PERSIST_KEY));
    for (const invalid of [{...doc,fontSize:14}, {...doc,colors:{}}, {...doc,colors:{...doc.colors,cyan:'url(example)'}}]) expect(() => api.installTerminalTheme(invalid)).toThrow();
    expect(JSON.stringify(store.get(api.TERMINAL_THEME_PERSIST_KEY))).toBe(saved);
    vi.resetModules(); const restored = (await fresh()).useTerminalPreferences();
    expect(restored.userTheme()).toBe(id); expect(restored.customTheme(id)).toEqual({...doc,name:'Midnight'});
  });
  it('initializes new users with dark theme and bundled JetBrains Mono', async () => {
    vi.resetModules();
    const {
      DEFAULT_TERMINAL_FONT_FAMILY_ID,
      DEFAULT_TERMINAL_THEME,
      DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED,
      TERMINAL_FONT_FAMILY_PERSIST_KEY,
      TERMINAL_THEME_PERSIST_KEY,
      TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY,
      ensureTerminalPreferencesInitialized,
      useTerminalPreferences,
    } = await import('./terminalPreferences');

    const loadSpy = vi.fn();
    const debouncedSave = vi.fn();
    const persist = {
      key(key: string): string {
        return key;
      },
      load<T>(_key: string, fallback: T): T {
        loadSpy(_key, fallback);
        return fallback;
      },
      save: vi.fn(),
      debouncedSave,
      remove: vi.fn(),
      clearAll: vi.fn(),
    };

    ensureTerminalPreferencesInitialized(persist);

    const prefs = useTerminalPreferences();
    expect(loadSpy).toHaveBeenCalledWith(TERMINAL_THEME_PERSIST_KEY, DEFAULT_TERMINAL_THEME);
    expect(loadSpy).toHaveBeenCalledWith(TERMINAL_FONT_FAMILY_PERSIST_KEY, DEFAULT_TERMINAL_FONT_FAMILY_ID);
    expect(loadSpy).toHaveBeenCalledWith(
      TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY,
      DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED,
    );
    expect(prefs.userTheme()).toBe(DEFAULT_TERMINAL_THEME);
    expect(prefs.fontFamilyId()).toBe('jetbrains');
    expect(prefs.workIndicatorEnabled()).toBe(DEFAULT_TERMINAL_WORK_INDICATOR_ENABLED);
    expect(prefs.followInput()).toBe(true);
    prefs.setFollowInput(false);
    expect(prefs.followInput()).toBe(false);
    expect(debouncedSave).toHaveBeenCalledWith("terminal:follow_input", false);

    prefs.setWorkIndicatorEnabled(false);
    expect(prefs.workIndicatorEnabled()).toBe(false);
    expect(debouncedSave).toHaveBeenCalledWith(TERMINAL_WORK_INDICATOR_ENABLED_PERSIST_KEY, false);
  });

  it('keeps an unknown persisted theme while resolving a safe in-memory fallback', async () => {
    vi.resetModules();
    const {
      DEFAULT_TERMINAL_THEME,
      TERMINAL_THEME_PERSIST_KEY,
      ensureTerminalPreferencesInitialized,
      resolveTerminalUserTheme,
      useTerminalPreferences,
    } = await import('./terminalPreferences');

    const debouncedSave = vi.fn();
    const persist = {
      key(key: string): string {
        return key;
      },
      load<T>(key: string, fallback: T): T {
        return (key === TERMINAL_THEME_PERSIST_KEY ? 'futureTheme' : fallback) as T;
      },
      save: vi.fn(),
      debouncedSave,
      remove: vi.fn(),
      clearAll: vi.fn(),
    };

    ensureTerminalPreferencesInitialized(persist);
    const prefs = useTerminalPreferences();
    expect(prefs.userTheme()).toBe('futureTheme');
    expect(resolveTerminalUserTheme(prefs.userTheme())).toBe(DEFAULT_TERMINAL_THEME);
    expect(debouncedSave).not.toHaveBeenCalled();

    prefs.setUserTheme('signalSafeDark');
    expect(prefs.userTheme()).toBe('signalSafeDark');
    expect(persist.save).toHaveBeenCalledWith(TERMINAL_THEME_PERSIST_KEY, 'signalSafeDark');
  });
});
