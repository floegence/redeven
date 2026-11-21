// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createTestI18nHelpers } from '../i18n/locales/testDictionaries';
import { createFlowerServiceLink } from './flowerServiceLink';
import { getLocalRuntime, mintEnvEntryTicketForApp } from '../services/controlplaneApi';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { prepareCenterApplication } from '../services/centerApplication';
import { desktopShellWebServiceWindowOpenAvailable, openWebServiceWindowInDesktopShell } from '../services/desktopShellBridge';

vi.mock('../services/controlplaneApi', () => ({ getLocalRuntime: vi.fn(), mintEnvEntryTicketForApp: vi.fn(), getEnvPublicIDFromSession: () => 'env-test' }));
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: vi.fn() }));
vi.mock('../services/desktopShellBridge', () => ({ desktopShellWebServiceWindowOpenAvailable: vi.fn(), openWebServiceWindowInDesktopShell: vi.fn() }));
vi.mock('../services/sandboxOrigins', () => ({ trustedLauncherOriginFromSandboxLocation: () => 'https://pf-session.test' }));
vi.mock('../services/centerApplication', () => ({ prepareCenterApplication: vi.fn() }));
const origin = 'http://127.0.0.1:8000';
const appPath = '/docs?part=1#intro';
const url = origin + appPath;
const session = { forward: { forward_id: 'session', target_url: origin }, app_path: appPath, ephemeral: true };
function setup() {
  const scope = { environment: 'env-test', generation: 1, execute: true };
  const link = createFlowerServiceLink(createTestI18nHelpers('en-US'), () => scope.environment, () => scope.generation, () => scope.execute);
  const popup = { close: vi.fn(), location: { assign: vi.fn() } };
  const reserve = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  vi.mocked(fetchSessionJSON).mockResolvedValueOnce(session).mockResolvedValue(undefined);
  vi.mocked(getLocalRuntime).mockResolvedValue({ mode: 'local', env_public_id: 'env-test' });
  return { scope, link, popup, reserve };
}
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); });

it('only classifies explicit canonical HTTP(S) loopback addresses', () => {
  const { link } = setup();
  for (const href of [url, 'https://localhost', 'http://127.255.0.2:5000/file.png', 'http://[::1]:80']) expect(link.matches(href), href).toBe(true);
  for (const href of ['8000', '/path', 'http://localhost.example', 'http://0.0.0.0', 'http://127.1', 'http://127.0.0.999', 'http://127.0.0.1:0', 'http://u@localhost', 'http://localhost\\@other', 'http://10.1.1.1', '//localhost', 'file:///tmp/a']) expect(link.matches(href), href).toBe(false);
});
it.each(['local', 'center', 'remote', 'desktop'])('hands the exact environment route to %s', async mode => {
  const { link, reserve, popup } = setup();
  if (mode === 'remote') { vi.mocked(getLocalRuntime).mockResolvedValue(null); vi.mocked(mintEnvEntryTicketForApp).mockResolvedValue('one-time'); }
  if (mode === 'center') { vi.mocked(getLocalRuntime).mockResolvedValue({ mode: 'local', env_public_id: 'env-test', web_entry: 'center-v1' }); vi.mocked(prepareCenterApplication).mockResolvedValue('https://app.test/__center/start'); }
  if (mode === 'desktop') { vi.mocked(desktopShellWebServiceWindowOpenAvailable).mockReturnValue(true); vi.mocked(openWebServiceWindowInDesktopShell).mockResolvedValue({ ok: true }); }
  const opening = link.open(url);
  if (mode !== 'desktop') expect(reserve).toHaveBeenCalledWith('about:blank', '_blank');
  await opening;
  expect(fetchSessionJSON).toHaveBeenCalledWith('/_redeven_proxy/api/forward-sessions', { method: 'POST', body: JSON.stringify({ target: url }) });
  const protectedURL = window.location.origin + '/pf/session' + appPath;
  if (mode === 'desktop') {
    expect(reserve).not.toHaveBeenCalled();
    expect(openWebServiceWindowInDesktopShell).toHaveBeenCalledWith(expect.objectContaining({ url: protectedURL, target_url: origin, forward_id: 'session', presentation: 'browser' }));
  } else if (mode === 'remote') {
    const destination = new URL(popup.location.assign.mock.calls[0][0]);
    expect(destination.origin).toBe('https://pf-session.test');
    expect(JSON.parse(atob(destination.hash.split('=')[1].replace(/-/g, '+').replace(/_/g, '/')))).toMatchObject({ env_public_id: 'env-test', code_space_id: 'session', app_path: appPath, entry_ticket: 'one-time' });
  } else if (mode === 'center') {
    expect(prepareCenterApplication).toHaveBeenCalledWith('pf', 'session', appPath);
    expect(popup.location.assign).toHaveBeenCalledWith('https://app.test/__center/start');
  } else expect(popup.location.assign).toHaveBeenCalledWith(protectedURL);
  expect(popup.location.assign).not.toHaveBeenCalledWith(url);
});
it.each(['permission', 'blocked', 'switched', 'last-hop', 'desktop-only', 'offline', 'denied'])('fails without a raw handoff when %s', async reason => {
  const { link, scope, reserve, popup } = setup();
  if (reason === 'blocked') reserve.mockReturnValue(null);
  if (reason === 'permission') scope.execute = false;
  if (reason === 'desktop-only') vi.mocked(fetchSessionJSON).mockReset().mockResolvedValueOnce({ ...session, forward: { ...session.forward, access_mode: 'desktop_loopback' } });
  if (reason === 'denied') vi.mocked(fetchSessionJSON).mockReset().mockRejectedValue(new Error('Forbidden'));
  if (reason === 'offline') vi.mocked(getLocalRuntime).mockRejectedValue(new Error('Unavailable'));
  if (reason === 'last-hop') vi.mocked(fetchSessionJSON).mockReset().mockResolvedValueOnce(session).mockImplementationOnce(async () => { scope.generation++; });
  const opening = link.open(url);
  if (reason === 'switched') scope.environment = 'different';
  await expect(opening).rejects.toThrow();
  if (['permission', 'blocked'].includes(reason)) expect(fetchSessionJSON).not.toHaveBeenCalled();
  else expect(popup.close).toHaveBeenCalledOnce();
  expect(popup.location.assign).not.toHaveBeenCalled();
  expect(openWebServiceWindowInDesktopShell).not.toHaveBeenCalled();
});
