import type { AppearanceRequest, AppearanceUpdate } from '../../main/desktopThemeState';

export function fixtureAppearanceRuntime():AppearanceRequest {
  const owner = {};
  let entry:{revision:number;value:AppearanceUpdate['value']} | undefined;
  return async (update, expectedOwner) => {
    if (update) {
      if (expectedOwner !== owner || update.revision !== (entry?.revision ?? 0)) throw new Error('Appearance conflict');
      entry = {revision:update.revision+1,value:update.value};
    }
    return {owner,entry};
  };
}
