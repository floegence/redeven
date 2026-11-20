// @vitest-environment jsdom
import { expect,it,vi } from 'vitest';
import { personalUIFixture } from '../../test/personalUIFixture';
import { installTerminalTheme,removeTerminalTheme,useTerminalPreferences,ensureTerminalPreferencesInitialized } from './terminalPreferences';
import { terminalPresetDocument } from './terminalThemeDocument';
import { TERMINAL_THEME_DEFINITIONS } from '@floegence/floeterm-terminal-web/semantic';

it('recovers both terminal documents from the owner without client storage and never acknowledges a failed write',async()=>{
  const fixture=await personalUIFixture('terminal-test');
  let release=fixture.dispose;
  try {
    const doc=terminalPresetDocument(TERMINAL_THEME_DEFINITIONS[0]), prefs=useTerminalPreferences();
    await installTerminalTheme(doc); const first=prefs.userTheme();
    await installTerminalTheme(doc); const second=prefs.userTheme();
    await installTerminalTheme({...doc,name:'Midnight'},second);
    release(); localStorage.clear(); release=await fixture.connect();
    expect(prefs.userTheme()).toBe(second); expect(prefs.customTheme(first)).toEqual(doc);
    expect(prefs.customTheme(second)?.name).toBe('Midnight');
    await removeTerminalTheme(first); expect(prefs.userTheme()).toBe(second);
    fixture.failWrites(true); await expect(removeTerminalTheme(second)).rejects.toThrow();
    expect(prefs.customTheme(second)).toBeDefined(); fixture.failWrites(false);
    await removeTerminalTheme(second); expect(prefs.userTheme()).toBe('dark'); expect(prefs.customThemes()).toEqual([]);
    for (const invalid of [{...doc,fontSize:14},{...doc,colors:{}}]) expect(()=>installTerminalTheme(invalid)).toThrow();
  } finally { release(); }
});

it('keeps device font and input choices outside the palette library',()=>{
  const save=vi.fn();
  ensureTerminalPreferencesInitialized({key:key=>key,load:<T>(_key:string,fallback:T)=>fallback,save:vi.fn(),debouncedSave:save,remove:vi.fn(),clearAll:vi.fn()});
  const prefs=useTerminalPreferences(); expect(prefs.fontFamilyId()).toBe('jetbrains'); expect(prefs.followInput()).toBe(true);
  prefs.setFollowInput(false); expect(save).toHaveBeenCalledWith('terminal:follow_input',false);
});
