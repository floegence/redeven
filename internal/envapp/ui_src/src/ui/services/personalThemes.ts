import { BUILT_IN_SHELL_THEME_DEFAULTS } from '@floegence/floe-webapp-core/themes';
import { putCustomShellTheme, withoutCustomTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import { createClientId } from '../utils/clientId';
import { changePersonalUI } from './personalUI';
import { desktopThemeBridge } from './desktopTheme';

export async function installClientTheme(document:unknown, existingID?:string) {
  const desktop = desktopThemeBridge();
  if (desktop) { await desktop.saveCustomTheme!(document,existingID); return; }
  return changePersonalUI('shell', current => {
    const {entries,entry,mode} = putCustomShellTheme(current.library,document,createClientId,existingID);
    return {...current,[mode]:entry.id,library:entries};
  });
}

export async function removeClientTheme(id:string) {
  const desktop = desktopThemeBridge();
  if (desktop) { await desktop.removeCustomTheme!(id); return; }
  return changePersonalUI('shell', current => ({...current,
    light:current.light === id ? BUILT_IN_SHELL_THEME_DEFAULTS.light : current.light,
    dark:current.dark === id ? BUILT_IN_SHELL_THEME_DEFAULTS.dark : current.dark,
    library:withoutCustomTheme(current.library,id),
  }));
}
