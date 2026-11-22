import type { Appearance, AppearanceRequest } from '../../main/desktopThemeState';
import { BUILT_IN_SHELL_THEME_DEFAULTS } from '../../shared/floeThemeMetadata';

export function fixtureAppearanceRuntime():AppearanceRequest {
  const owner = {};
  let entry:{revision:number;value:Appearance} | undefined;
  return async (update, expectedOwner) => {
    if (update) {
      if (expectedOwner !== owner || update.revision !== (entry?.revision ?? 0)) throw new Error('Appearance conflict');
      const current = entry?.value ?? {source:'system',...BUILT_IN_SHELL_THEME_DEFAULTS,library:[]};
      entry = {revision:update.revision+1,value:'value' in update ? update.value : {...current,[update.selection.field]:update.selection.name}};
    }
    return {owner,entry};
  };
}
