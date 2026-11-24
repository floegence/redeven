import type { ManagedWebEntranceContext } from '../../../../../../desktop/src/shared/desktopShellWebServiceWindowIPC';
import type { I18nHelpers } from '../i18n';
import type { PortForward } from '../pages/EnvPortForwardsPage';
import { getLocalRuntime } from './controlplaneApi';
import { readDesktopSessionContextSnapshot } from './desktopSessionContext';
import { desktopShellWebServiceWindowOpenAvailable } from './desktopShellBridge';
import { fetchSessionJSON } from './sessionHTTP';
import { openWebServiceRoute, resolveWebServiceOpenRoute } from './webServiceWindows';

export type ForwardSession = Readonly<{
  forward: PortForward; app_path: string; ephemeral: boolean; managed_entrance?: ManagedWebEntranceContext;
}>;

export function requestAddressSession(target: string): Promise<ForwardSession> {
  return fetchSessionJSON('/_redeven_proxy/api/forward-sessions', { method: 'POST', body: JSON.stringify({ target }) });
}

export async function openWebServiceTarget(options: {
  i18n: I18nHelpers; popupName: string; assertCurrent: () => void; setStatus?: (status: string) => void;
  resolveTarget: () => Promise<{ forward: PortForward; appPath: string; managedEntrance?: ManagedWebEntranceContext }>;
}) {
  const { i18n, assertCurrent, setStatus = () => {} } = options;
  assertCurrent();
  const desktop = desktopShellWebServiceWindowOpenAvailable();
  const popup = desktop ? null : window.open('about:blank', options.popupName);
  if (!desktop && !popup) throw new Error(i18n.t('webServices.errors.popupBlocked'));
  try {
    const { forward, appPath, managedEntrance } = await options.resolveTarget();
    assertCurrent();
    const accessMode = forward.access_mode || 'unified_proxy';
    if (accessMode === 'desktop_loopback' && !desktop) throw new Error(i18n.t('webServices.errors.desktopLoopbackRequiresDesktop'));
    setStatus(i18n.t('webServices.status.resolvingRoute'));
    const localRuntime = await getLocalRuntime();
    assertCurrent();
    const route = resolveWebServiceOpenRoute({ forwardID: forward.forward_id, localRuntime, desktopContext: readDesktopSessionContextSnapshot(), appPath, desktopWindowAvailable: desktop });
    await openWebServiceRoute(route, forward.forward_id, forward.target_url, accessMode, appPath, desktop, setStatus, {
      missingEnvContext: i18n.t('webServices.errors.missingEnvContext'), opening: i18n.t('webServices.status.opening'),
      openingLocalProxy: i18n.t('webServices.status.openingLocalProxy'), updating: i18n.t('webServices.status.updating'),
      requestingEntryTicket: i18n.t('webServices.status.requestingEntryTicket'), desktopWindowFailed: i18n.t('webServices.errors.desktopWindowFailed'),
      popupBlocked: i18n.t('webServices.errors.popupBlocked'),
    }, popup, 'browser', undefined, managedEntrance, assertCurrent, forward.managed_service_id, forward.temporary_login);
  } catch (error) { popup?.close(); throw error; }
}
