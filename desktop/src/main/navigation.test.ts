import { describe, expect, it } from 'vitest';

import {
  desktopLoopbackBrowserDisplayURL,
  desktopLoopbackProtectedRouteURL,
  isAllowedAppNavigation,
  sessionRootNavigationAction,
  isAllowedWebServiceWindowNavigation,
  isPortForwardURLForForward,
  isDesktopLoopbackWebServiceURL,
  resolveDesktopLoopbackBrowserAddress,
  resolveWebServiceBrowserAddress,
  routeWebServiceTargetRequest,
  routeDesktopLoopbackTargetRequest,
  webServiceBrowserDisplayURL,
  webServiceBrowserPrivateAppLocation,
} from './navigation';
import { isLoopbackHost } from './localUIURL';

describe('navigation', () => {
  it('allows Gateway DNS endpoints only within their original authenticated origin', () => {
    const origin = 'https://runtime.example:23998/';
    expect(isAllowedAppNavigation('https://runtime.example:23998/_redeven_proxy/env/', origin)).toBe(true);
    for (const url of ['http://runtime.example:23998/', 'https://runtime.example:23999/', 'https://other.example:23998/', 'https://user:password@runtime.example:23998/']) {
      expect(isAllowedAppNavigation(url, origin)).toBe(false);
    }
  });
  it('recognizes supported loopback hosts', () => {
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('192.168.1.11')).toBe(false);
  });

  it('allows loopback urls on the Local UI port', () => {
    expect(isAllowedAppNavigation('http://127.0.0.1:43123/_redeven_proxy/env/', 'http://127.0.0.1:43123/')).toBe(true);
    expect(isAllowedAppNavigation('http://localhost:43123/cs/demo/', 'http://127.0.0.1:43123/')).toBe(true);
  });

  it('keeps filesystem paths from replacing the Env App shell', () => {
    const entry = 'http://127.0.0.1:43123/_redeven_proxy/env/';
    const base = 'http://127.0.0.1:43123/';
    for (const target of [base, entry, `${base}_redeven_proxy/env`, `${entry}index.html`, `${entry}workbench?q=one#latest`, `${entry}?tab=activity#latest`, `${entry}?surface=tessiven&window=service-canvas`, 'http://localhost:43123/_redeven_proxy/env/#latest']) {
      expect(sessionRootNavigationAction(target, base, entry)).toBe('allow');
    }
    for (const target of [
      `${base}Users/example-user/Downloads/code/test/pelican-ride.html`,
      `${base}missing.html`, `${entry}pelican-ride.html`, `${entry}pelican-ride%2ehtml`, `${base}_redeven_proxy/api/health`,
      `${entry}assets/index.js`, `${entry}browser/?instance=fixture`,
      'http://localhost:43123/Users/demo/report.html', 'file:///Users/demo/report.html',
      'file:///missing.html', 'javascript:alert(1)', 'invalid URL',
    ]) {
      expect(sessionRootNavigationAction(target, base, entry)).toBe('block');
    }
    expect(sessionRootNavigationAction('https://example.com/guide', base, entry)).toBe('external');
    expect(sessionRootNavigationAction('mailto:help@example.com', base, entry)).toBe('external');
    // Child CodeSpace routes retain the existing session-family policy.
    expect(isAllowedAppNavigation(`${base}cs/demo/`, base)).toBe(true);
  });

  it('preserves the provider bootstrap and Env App routes without accepting other same-origin paths', () => {
    const base = 'https://env-0123456789abcdef0123456789abcdef.sg.redeven.online/';
    const entry = `${base}_redeven_boot/#redeven=fixture`;
    expect(sessionRootNavigationAction(entry, base, entry)).toBe('allow');
    expect(sessionRootNavigationAction(`${base}_redeven_proxy/env/?tab=files#latest`, base, entry)).toBe('allow');
    expect(sessionRootNavigationAction(`${base}Users/demo/report.html`, base, entry)).toBe('block');
    expect(sessionRootNavigationAction('https://cs-workbench.sg.redeven.online/', base, entry)).toBe('allow');
  });

  it('allows explicit local interface navigation only for the reported host', () => {
    expect(isAllowedAppNavigation('http://192.168.1.11:43123/_redeven_proxy/env/', 'http://192.168.1.11:43123/')).toBe(true);
    expect(isAllowedAppNavigation('http://192.168.1.12:43123/_redeven_proxy/env/', 'http://192.168.1.11:43123/')).toBe(false);
  });

  it('rejects non-loopback or mismatched-port navigation', () => {
    expect(isAllowedAppNavigation('https://example.com', 'http://127.0.0.1:43123/')).toBe(false);
    expect(isAllowedAppNavigation('http://127.0.0.1:43124/', 'http://127.0.0.1:43123/')).toBe(false);
  });

  it('rejects unsupported sandbox navigation outside the remote session family', () => {
    expect(isAllowedAppNavigation(
      'https://files-workbench.us.redeven-sandbox.test/',
      'https://env-0123456789abcdef0123456789abcdef.us.redeven-sandbox.test/',
    )).toBe(false);
    expect(isAllowedAppNavigation(
      'https://cs-workbench.us.redeven-sandbox.test/',
      'https://env-0123456789abcdef0123456789abcdef.us.redeven-sandbox.test/',
    )).toBe(true);
  });

  it('keeps production remote session navigation inside one region family', () => {
    expect(isAllowedAppNavigation(
      'https://cs-workbench.sg.redeven.online/',
      'https://env-0123456789abcdef0123456789abcdef.sg.redeven.online/',
    )).toBe(true);
    expect(isAllowedAppNavigation(
      'https://cs-workbench.usw.redeven.online/',
      'https://env-0123456789abcdef0123456789abcdef.sg.redeven.online/',
    )).toBe(false);
    expect(isAllowedAppNavigation(
      'https://env-0123456789abcdef0123456789abcdef.sg.redeven.online/',
      'https://rt-123.sg.redeven.online/',
    )).toBe(true);
  });

  it('binds Web Service windows to the exact forward route', () => {
    expect(isPortForwardURLForForward('http://127.0.0.1:43123/pf/demo/docs', 'demo')).toBe(true);
    expect(isPortForwardURLForForward('https://pf-demo.sg.redeven.online/_redeven_boot/', 'demo')).toBe(true);
    expect(isPortForwardURLForForward('http://127.0.0.1:43123/pf/other/', 'demo')).toBe(false);
    expect(isAllowedWebServiceWindowNavigation(
      'https://pf-demo.sg.redeven.online/app',
      'https://env-session.sg.redeven.online/',
      'demo',
    )).toBe(true);
    expect(isAllowedWebServiceWindowNavigation(
      'https://pf-other.sg.redeven.online/app',
      'https://env-session.sg.redeven.online/',
      'demo',
    )).toBe(false);
  });

  it('maps the exact loopback service scope into its isolated Desktop origin', () => {
    expect(desktopLoopbackProtectedRouteURL(
      'http://pf-deepseek.localhost:62003/settings/models?q=1#provider',
      'http://127.0.0.1:62003/',
      'deepseek',
    )).toBe('http://127.0.0.1:62003/pf/deepseek/settings/models?q=1#provider');
    expect(desktopLoopbackProtectedRouteURL(
      'http://127.0.0.1:62003/pf/deepseek/settings/models?q=1#provider',
      'http://127.0.0.1:62003/',
      'deepseek',
    )).toBe('http://127.0.0.1:62003/pf/deepseek/settings/models?q=1#provider');
    expect(desktopLoopbackProtectedRouteURL(
      'http://pf-other.localhost:62003/',
      'http://127.0.0.1:62003/',
      'deepseek',
    )).toBeNull();

    const route = 'http://pf-demo.localhost:43123/';
    expect(routeWebServiceTargetRequest(
      'http://127.0.0.1:3000/assets/app.js?rev=1',
      route,
      'http://localhost:3000/',
      'demo',
    )).toBe('http://pf-demo.localhost:43123/assets/app.js?rev=1');
    expect(routeWebServiceTargetRequest(
      'ws://127.42.0.9:3000/plugins/live',
      route,
      'http://localhost:3000/',
      'demo',
    )).toBe('ws://pf-demo.localhost:43123/plugins/live');
    expect(routeWebServiceTargetRequest(
      'http://localhost:3000/pf/demo',
      route,
      'http://127.0.0.1:3000/',
      'demo',
    )).toBe('http://pf-demo.localhost:43123/pf/demo');
  });

  it('maps one HTTP target into only its persisted Desktop loopback origin', () => {
    expect(routeDesktopLoopbackTargetRequest(
      'http://127.0.0.1:3000/assets/app.js?rev=1',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBe('http://127.0.0.1:45123/assets/app.js?rev=1');
    expect(routeDesktopLoopbackTargetRequest(
      'ws://localhost:3000/socket',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBe('ws://127.0.0.1:45123/socket');
    expect(routeDesktopLoopbackTargetRequest(
      'http://localhost:3001/assets/app.js',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBeNull();
    expect(routeDesktopLoopbackTargetRequest(
      'https://localhost:3000/assets/app.js',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBeNull();
  });

  it('projects and edits Desktop loopback locations as the original service URL', () => {
    expect(isDesktopLoopbackWebServiceURL(
      'http://127.0.0.1:45123/models?provider=local',
      'http://127.0.0.1:45123/',
    )).toBe(true);
    expect(isDesktopLoopbackWebServiceURL(
      'ws://127.0.0.1:45123/models/live',
      'http://127.0.0.1:45123/',
    )).toBe(true);
    expect(isDesktopLoopbackWebServiceURL(
      'http://127.0.0.1:45124/models',
      'http://127.0.0.1:45123/',
    )).toBe(false);
    expect(desktopLoopbackBrowserDisplayURL(
      'http://127.0.0.1:45123/models?provider=local#active',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBe('http://localhost:3000/models?provider=local#active');
    expect(desktopLoopbackBrowserDisplayURL(
      'http://127.0.0.1:45123/_redeven_boot/?env=env_demo#redeven=secret',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBe('http://localhost:3000/');
    expect(resolveDesktopLoopbackBrowserAddress(
      '/settings/models?provider=local',
      'http://127.0.0.1:45123/',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBe('http://127.0.0.1:45123/settings/models?provider=local');
    expect(resolveDesktopLoopbackBrowserAddress(
      'http://localhost:4000/',
      'http://127.0.0.1:45123/',
      'http://localhost:3000/',
      'http://127.0.0.1:45123/',
    )).toBeNull();
  });

  it('does not map remote, cross-port, cross-protocol, or external requests', () => {
    expect(routeWebServiceTargetRequest(
      'http://localhost:3001/assets/app.js',
      'http://pf-demo.localhost:43123/',
      'http://localhost:3000/',
      'demo',
    )).toBeNull();
    expect(routeWebServiceTargetRequest(
      'https://localhost:3000/assets/app.js',
      'http://pf-demo.localhost:43123/',
      'http://localhost:3000/',
      'demo',
    )).toBeNull();
    expect(routeWebServiceTargetRequest(
      'https://pf-demo.sg.redeven.online/assets/app.js',
      'https://pf-demo.sg.redeven.online/',
      'http://localhost:3000/',
      'demo',
    )).toBeNull();
    expect(routeWebServiceTargetRequest(
      'https://cdn.example.com/app.js',
      'http://pf-demo.localhost:43123/',
      'http://localhost:3000/',
      'demo',
    )).toBeNull();
    expect(routeWebServiceTargetRequest(
      'file:///tmp/app.js',
      'http://pf-demo.localhost:43123/',
      'http://localhost:3000/',
      'demo',
    )).toBeNull();
  });

  it('resolves browser address input inside the exact Web Service route', () => {
    expect(resolveWebServiceBrowserAddress(
      '/docs?q=1#api',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBe('http://127.0.0.1:43123/pf/demo/docs?q=1#api');
    expect(resolveWebServiceBrowserAddress(
      'settings',
      'https://pf-demo.sg.redeven.online/app/',
      'http://localhost:3000/',
      'https://env-session.sg.redeven.online/',
      'demo',
    )).toBe('https://pf-demo.sg.redeven.online/settings');
    expect(resolveWebServiceBrowserAddress(
      '?tab=logs',
      'https://pf-demo.sg.redeven.online/app',
      'http://localhost:3000/',
      'https://env-session.sg.redeven.online/',
      'demo',
    )).toBe('https://pf-demo.sg.redeven.online/app?tab=logs');
    expect(resolveWebServiceBrowserAddress(
      'localhost:3000/docs',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBe('http://127.0.0.1:43123/pf/demo/docs');
    expect(resolveWebServiceBrowserAddress(
      '3000',
      'http://127.0.0.1:43123/pf/demo/docs',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBe('http://127.0.0.1:43123/pf/demo/');
    expect(resolveWebServiceBrowserAddress(
      '3000/api?tab=routes#public',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBe('http://127.0.0.1:43123/pf/demo/api?tab=routes#public');
    expect(resolveWebServiceBrowserAddress(
      ':3000',
      'http://127.0.0.1:43123/pf/demo/docs',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBe('http://127.0.0.1:43123/pf/demo/');
  });

  it('projects protected Web Service routes as the user-facing target address', () => {
    expect(webServiceBrowserDisplayURL(
      'http://127.0.0.1:43123/pf/demo/docs?q=1#api',
      'http://localhost:3000/',
      'demo',
    )).toBe('http://localhost:3000/docs?q=1#api');
    expect(webServiceBrowserDisplayURL(
      'https://pf-demo.sg.redeven.online/app/settings?tab=logs',
      'http://127.0.0.1:8080/',
      'demo',
    )).toBe('http://127.0.0.1:8080/app/settings?tab=logs');
    expect(webServiceBrowserDisplayURL(
      'https://pf-demo.sg.redeven.online/_redeven_boot/?env=env_demo#redeven=secret',
      'http://localhost:3000/',
      'demo',
    )).toBe('http://localhost:3000/');
  });

  it('extracts an app location only from the exact private Web Service origin', () => {
    expect(webServiceBrowserPrivateAppLocation(
      'http://pf-demo.localhost:43123/docs?q=1#api',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBe('/docs?q=1#api');
    expect(webServiceBrowserPrivateAppLocation(
      'https://pf-demo.sg.redeven.online/docs',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
    expect(webServiceBrowserPrivateAppLocation(
      'http://pf-demo.localhost:43124/docs',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
  });

  it('rejects browser address input outside the current forward', () => {
    expect(resolveWebServiceBrowserAddress(
      'https://pf-other.sg.redeven.online/',
      'https://pf-demo.sg.redeven.online/',
      'http://localhost:3000/',
      'https://env-session.sg.redeven.online/',
      'demo',
    )).toBeNull();
    expect(resolveWebServiceBrowserAddress(
      'file:///tmp/demo',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
    expect(resolveWebServiceBrowserAddress(
      'http://localhost:4000/',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
    expect(resolveWebServiceBrowserAddress(
      'baidu.com',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
    expect(resolveWebServiceBrowserAddress(
      '4000',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
    expect(resolveWebServiceBrowserAddress(
      '65536',
      'http://127.0.0.1:43123/pf/demo/',
      'http://localhost:3000/',
      'http://127.0.0.1:43123/',
      'demo',
    )).toBeNull();
  });
});
