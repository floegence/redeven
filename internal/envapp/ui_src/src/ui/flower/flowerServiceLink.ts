import type { FlowerSurfaceAdapter } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import type { I18nHelpers } from '../i18n';
import { parseSupportedWebServiceTarget } from '../services/webServiceAddress';
import { openWebServiceTarget, requestAddressSession } from '../services/webServiceOpening';

export function createFlowerServiceLink(i18n: I18nHelpers, environment: () => string, generation: () => number, canExecute: () => boolean, signal?: AbortSignal): NonNullable<FlowerSurfaceAdapter['messageLink']> {
  const owner = environment();
  const matches = (href: string) => parseSupportedWebServiceTarget(href, true) !== null;
  return {
    matches,
    get openLabel() { return i18n.t('webServices.actions.openEnvironmentService'); },
    get copyLabel() { return i18n.t('editContextMenu.copyLink'); },
    async open(href) {
      const revision = generation();
      const assertCurrent = () => {
        if (!owner || environment() !== owner || generation() !== revision || signal?.aborted) throw new Error(i18n.t('webServices.errors.missingEnvContext'));
        if (!canExecute()) throw new Error(i18n.t('webServices.permission.executeRequired'));
      };
      if (!matches(href)) throw new Error(i18n.t('flowerSurface.chat.media.linkUnavailable'));
      await openWebServiceTarget({ i18n, assertCurrent, popupName: '_blank', resolveTarget: async () => {
        const session = await requestAddressSession(href);
        return { forward: session.forward, appPath: session.app_path, managedEntrance: session.managed_entrance };
      } });
    },
  };
}
