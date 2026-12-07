import { describe, expect, it } from 'vitest';

import {
  desktopPrivateBridgeRequestHeaders,
  type DesktopRequestHeaders,
  desktopRequestSourceScope,
  resolveDesktopSessionTransport,
  shouldFailDesktopSessionMainDocument,
} from './desktopSessionTransport';
import type { DesktopSessionTarget } from './desktopTarget';
import type { StartupReport } from './startup';
import { desktopRuntimeTargetID } from '../shared/desktopRuntimePlacement';
import { buildSSHDesktopTarget } from './desktopTarget';

const localTarget: DesktopSessionTarget = {
  kind: 'local_environment',
  session_key: 'env:local:local_host',
  environment_id: 'local',
  label: 'Local Environment',
  route: 'local_host',
  local_environment_kind: 'local',
  has_local_hosting: true,
  has_remote_desktop: false,
};

const localStartup: StartupReport = {
  local_ui_url: 'http://100.126.191.114:23998/',
  local_ui_urls: ['http://100.126.191.114:23998/', 'http://192.168.1.20:23998/'],
  local_ui_bridge_url: 'http://127.0.0.1:43123/',
  local_ui_bridge_token: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
};

describe('resolveDesktopSessionTransport', () => {
  it('isolates SSH targets that report identical public localhost addresses', () => {
    const transports = ['gzcom', 'gzlight'].map((host, index) => {
      const ssh = { ssh_destination: host, ssh_port: 22, auth_mode: 'key_agent' as const, connect_timeout_seconds: 10 };
      const placement = { kind: 'host_process' as const, runtime_root: '~/.redeven' };
      const id = desktopRuntimeTargetID({ kind: 'ssh_host', ssh }, placement);
      const target = buildSSHDesktopTarget({ ...ssh, runtime_root: placement.runtime_root, bootstrap_strategy: 'auto', release_base_url: '' }, { environmentID: id, label: host });
      return resolveDesktopSessionTransport(target, {
        ...localStartup,
        local_ui_url: 'http://localhost:23998/', local_ui_urls: ['http://localhost:23998/'],
        local_ui_bridge_url: `http://127.0.0.1:${43123 + index}/`,
      });
    });
    expect(transports.map((transport) => transport.baseURL)).toEqual(['http://127.0.0.1:43123/', 'http://127.0.0.1:43124/']);
    expect(transports[0]!.partition).not.toBe(transports[1]!.partition);
    expect(transports.every((transport) => transport.kind === 'placement_bridge' && transport.proxyPolicy === 'direct')).toBe(true);
  });
  it('uses the trusted bridge for a native Local Environment without public URL fallback', () => {
    expect(resolveDesktopSessionTransport(localTarget, localStartup)).toEqual({
      kind: 'native_local_bridge',
      baseURL: 'http://127.0.0.1:43123/',
      entryURL: 'http://127.0.0.1:43123/_redeven_proxy/env/',
      displayURL: 'http://127.0.0.1:43123/',
      allowedBaseURL: 'http://127.0.0.1:43123/',
      proxyPolicy: 'direct',
      partition: 'redeven-direct:env%3Alocal%3Alocal_host',
    });
  });

  it('opens a native Local Environment from a bridge-only Desktop startup report', () => {
    expect(resolveDesktopSessionTransport(localTarget, {
      ...localStartup,
      local_ui_url: '',
      local_ui_urls: [],
    })).toEqual({
      kind: 'native_local_bridge',
      baseURL: 'http://127.0.0.1:43123/',
      entryURL: 'http://127.0.0.1:43123/_redeven_proxy/env/',
      displayURL: 'http://127.0.0.1:43123/',
      allowedBaseURL: 'http://127.0.0.1:43123/',
      proxyPolicy: 'direct',
      partition: 'redeven-direct:env%3Alocal%3Alocal_host',
    });
  });

  it('rejects a private bridge startup that omits authorization', () => {
    expect(() => resolveDesktopSessionTransport(localTarget, {
      ...localStartup,
      local_ui_bridge_token: undefined,
    })).toThrow(/authorization/iu);
  });

  it('fails closed when a native Local Environment omits the bridge URL', () => {
    const { local_ui_bridge_url: _bridge, ...startup } = localStartup;
    expect(() => resolveDesktopSessionTransport(localTarget, startup)).toThrow(/missing the trusted Local UI bridge URL/iu);
  });

  it('uses a direct isolated session for a placement bridge', () => {
    expect(resolveDesktopSessionTransport(localTarget, {
      ...localStartup,
      local_ui_url: 'http://127.0.0.1:44000/',
    }, { placementBridge: true })).toMatchObject({
      kind: 'placement_bridge',
      baseURL: 'http://127.0.0.1:43123/',
      entryURL: 'http://127.0.0.1:43123/_redeven_proxy/env/',
      proxyPolicy: 'direct',
    });
  });

  it('uses a non-persistent direct partition for SSH placement bridges', () => {
    const target: DesktopSessionTarget = {
      kind: 'ssh_environment',
      session_key: 'ssh:demo',
      environment_id: 'ssh-demo',
      label: 'SSH Demo',
      ssh_destination: 'demo-host',
      ssh_port: null,
      auth_mode: 'key_agent',
      runtime_root: '~/.redeven',
      bootstrap_strategy: 'auto',
      release_base_url: 'https://github.com/floegence/redeven/releases',
    };
    const transport = resolveDesktopSessionTransport(target, {
      local_ui_url: '',
      local_ui_urls: [],
      local_ui_bridge_url: 'http://127.0.0.1:44000/',
      local_ui_bridge_token: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    });
    expect(transport.kind).toBe('placement_bridge');
    expect(transport.proxyPolicy).toBe('direct');
    expect(transport.baseURL).toBe('http://127.0.0.1:44000/');
    expect(transport.displayURL).toBe('http://127.0.0.1:44000/');
    expect(transport.partition.startsWith('persist:')).toBe(false);
  });

  it('requires explicit Gateway access modes and isolates proxy, managed bridge and direct sessions', () => {
    const target: DesktopSessionTarget = {
      kind: 'gateway_environment',
      session_key: 'gateway:demo:env:one:session:token',
      environment_id: 'gateway-env',
      label: 'Gateway Env',
      connection_id: 'demo',
      gateway_label: 'Gateway',
      gateway_env_id: 'one',
      gateway_session_id: 'token',
    };
    expect(() => resolveDesktopSessionTransport(target, localStartup)).toThrow('Gateway session requires a member transport.');
    const startup = { local_ui_url: 'https://runtime.example/', local_ui_urls: ['https://runtime.example/'] };
    const proxy = resolveDesktopSessionTransport(target, startup, { gatewayMember: true });
    expect(proxy).toMatchObject({ kind: 'gateway_member', proxyPolicy: 'gateway', allowedBaseURL: 'https://runtime.example/' });
    expect(proxy.entryURL).toBe('https://runtime.example/_redeven_proxy/env/');
    expect(proxy.partition).not.toBe('');
    expect(proxy.partition.startsWith('persist:')).toBe(false);

  });

  it('keeps Provider remote sessions on system proxy policy', () => {
    const target: DesktopSessionTarget = { ...localTarget, session_key: 'env:remote:remote_desktop', route: 'remote_desktop' };
    expect(resolveDesktopSessionTransport(target, {
      local_ui_url: 'https://provider.example.invalid/session/token',
      local_ui_urls: ['https://provider.example.invalid/session/token'],
    })).toMatchObject({
      kind: 'provider_remote',
      entryURL: 'https://provider.example.invalid/session/token',
      proxyPolicy: 'system',
      partition: '',
    });
  });

  it('keeps external Local UI sessions on system proxy policy', () => {
    const target: DesktopSessionTarget = {
      kind: 'external_local_ui',
      session_key: 'url:http%3A%2F%2F192.168.1.20%3A23998%2F',
      environment_id: 'external',
      external_local_ui_url: 'http://192.168.1.20:23998/',
      label: 'External',
    };
    expect(resolveDesktopSessionTransport(target, {
      local_ui_url: 'http://192.168.1.20:23998/',
      local_ui_urls: ['http://192.168.1.20:23998/'],
    })).toMatchObject({
      kind: 'external_local_ui',
      proxyPolicy: 'system',
      partition: '',
    });
  });
});

describe('shouldFailDesktopSessionMainDocument', () => {
  const response = {
    lifecycle: 'opening' as const,
    resourceType: 'mainFrame',
    statusCode: 503,
    webContentsID: 42,
    rootWebContentsID: 42,
  };

  it('fails an opening root document immediately on HTTP errors', () => {
    expect(shouldFailDesktopSessionMainDocument(response)).toBe(true);
  });

  it('does not treat successful documents, subresources, child windows, or open sessions as opening failures', () => {
    expect(shouldFailDesktopSessionMainDocument({ ...response, statusCode: 200 })).toBe(false);
    expect(shouldFailDesktopSessionMainDocument({ ...response, resourceType: 'xhr' })).toBe(false);
    expect(shouldFailDesktopSessionMainDocument({ ...response, webContentsID: 43 })).toBe(false);
    expect(shouldFailDesktopSessionMainDocument({ ...response, lifecycle: 'open' })).toBe(false);
  });
});

describe('desktopPrivateBridgeRequestHeaders', () => {
  it.each(['native_local_bridge', 'placement_bridge'] as const)('preserves authenticated main-process fetches on the exact %s origin', (kind) => {
    const transport = { ...resolveDesktopSessionTransport(localTarget, localStartup), kind };
    const url = `${transport.baseURL}api/local/codespaces/demo`;
    const requestHeaders = desktopPrivateBridgeRequestHeaders(transport, localStartup, url, { Accept: 'application/json' });
    const details = { url, resourceType: 'other', requestHeaders };
    const scope = desktopRequestSourceScope(details, localStartup);
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, requestHeaders, scope)).toEqual(requestHeaders);
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, requestHeaders, {
      ...scope, verifiedLocalHost: true, tessivenSource: 'a'.repeat(72),
    })).toEqual(requestHeaders);
    for (const target of ['http://127.0.0.1:43124/', 'https://127.0.0.1:43123/', 'http://example.com:43123/',
      `http://${'a'.repeat(48)}.localhost:43123/`]) {
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, target, requestHeaders, scope))
        .toEqual({ Accept: 'application/json' });
    }
  });

  it('requires one exact owner credential for a contextless main-process request', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    const url = `${transport.baseURL}api/local/codespaces/demo`;
    const header = 'X-Redeven-Desktop-Bridge-Token';
    const token = localStartup.local_ui_bridge_token!;
    const invalidHeaders: DesktopRequestHeaders[] = [{}, { [header]: 'forged' }, { [header]: Buffer.alloc(32, 7).toString('base64url') }, { [header]: [token] },
      { [header]: token, [header.toLowerCase()]: token }];
    for (const requestHeaders of invalidHeaders) {
      const scope = desktopRequestSourceScope({ url, resourceType: 'other', requestHeaders }, localStartup);
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, requestHeaders, scope)).toEqual({});
    }
    const requestHeaders = { [header.toLowerCase()]: token };
    expect(desktopRequestSourceScope({ url, resourceType: 'other', requestHeaders, webContentsId: -1 }, localStartup)).toEqual({});
    expect(desktopRequestSourceScope({ url, resourceType: 'other', requestHeaders })).not.toEqual({});
    expect(desktopRequestSourceScope({ url, resourceType: 'other', requestHeaders }, { local_ui_bridge_token: 'forged' })).not.toEqual({});
    for (const source of [{ webContentsId: 12 }, { initiatorOrigin: '' }, { initiatorOrigin: 'null' },
      { initiatorOrigin: 'https://example.com' }, { frame: { url: 'about:blank' } },
      { frame: { url: `http://${'a'.repeat(48)}.localhost:43123/` } }, { resourceType: 'script' }]) {
      const scope = desktopRequestSourceScope({ url, resourceType: 'other', requestHeaders, ...source }, localStartup);
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, requestHeaders, scope)).toEqual({});
    }
  });

  it('authorizes frame-less workers only from their browser-reported private origin', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    const url = `${transport.baseURL}_redeven_proxy/env/assets/elk-worker.js`;
    const forged = { 'x-redeven-desktop-bridge-token': 'forged', Accept: '*/*' };
    const details = { url, resourceType: 'script', initiatorOrigin: new URL(transport.baseURL).origin };
    const scope = desktopRequestSourceScope(details);
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, scope))
      .toEqual({ Accept: '*/*', 'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token });
    for (const origin of ['', 'null', 'https://example.com', 'http://127.0.0.1:43124',
      'https://127.0.0.1:43123', `http://${'a'.repeat(48)}.localhost:43123`]) {
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, desktopRequestSourceScope({ ...details, initiatorOrigin: origin })))
        .toEqual({ Accept: '*/*' });
    }
    for (const requestingFrameURL of ['', 'about:blank', 'https://example.com/']) {
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, desktopRequestSourceScope({ ...details, frame: { url: requestingFrameURL } })))
        .toEqual({ Accept: '*/*' });
    }
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup,
      'http://127.0.0.1:43124/_redeven_proxy/env/assets/elk-worker.js', forged, scope))
      .toEqual({ Accept: '*/*' });
    const workerHeaders = desktopPrivateBridgeRequestHeaders(transport, localStartup,
      `${transport.baseURL}_redeven_proxy/api/settings`, {}, { ...scope, verifiedLocalHost: true, tessivenSource: 'a'.repeat(72) });
    expect(workerHeaders).not.toHaveProperty('X-Redeven-Host-Access');
    expect(workerHeaders).not.toHaveProperty('X-Redeven-Tessiven-Source');
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged,
      desktopRequestSourceScope({ ...details, initiatorOrigin: undefined, frame: null })))
      .toEqual({ Accept: '*/*' });
  });

  it('never sends private credentials to plugin origins or on plugin frame requests', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    const pluginURL = `http://${'a'.repeat(48)}.localhost:43123/index.html`;
    const forged = { 'x-redeven-desktop-bridge-token': 'forged', Accept: '*/*' };
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, pluginURL, forged)).toEqual({ Accept: '*/*' });
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup,
      'http://127.0.0.1:43123/api/local/runtime', forged, { requestingFrameURL: pluginURL }))
      .toEqual({ Accept: '*/*' });
    expect(desktopPrivateBridgeRequestHeaders(transport, localStartup,
      'http://127.0.0.1:43123/api/local/runtime', {}, { requestingFrameURL: transport.entryURL }))
      .toEqual({ 'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token });
  });

  it('limits graphical windows to the numeric carrier and their own bootstrap', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    const scope = { webServiceForwardID: 'owned', graphicalWindow: true };
    for (const path of ['/pf/owned/_redeven_desktop/', '/pf/owned/_redeven_window/connect', '/pf/owned/_redeven_window/spend', '/flowersec/v5/direct', '/_redeven_proxy/host-application-assets/digest/js/Client.js']) {
      for (const scheme of ['http', 'ws']) {
        expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, `${scheme}://127.0.0.1:43123${path}`, {}, scope))
          .toEqual({ 'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token });
      }
    }
    for (const url of ['http://127.0.0.1:43123/pf/other/', 'http://127.0.0.1:43123/api/local/direct/connect_artifact', 'http://127.0.0.1:43123/_redeven_proxy/api/remote-desktop', 'http://pf-owned.localhost:43123/', 'http://127.0.0.1:43124/pf/owned/', 'https://127.0.0.1:43123/pf/owned/']) {
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, {}, scope)).toEqual({});
    }
  });

  it('injects private authorization only on the exact bridge origin', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'http://127.0.0.1:43123/_redeven_proxy/env/assets/app.js',
      { Accept: '*/*' },
    )).toEqual({
      Accept: '*/*',
      'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token,
    });
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'ws://127.0.0.1:43123/flowersec/v5/direct',
      { Upgrade: 'websocket' },
    )).toEqual({
      Upgrade: 'websocket',
      'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token,
    });
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'https://127.0.0.1:43123/flowersec/v5/direct',
      { Accept: '*/*' },
    )).toEqual({ Accept: '*/*' });
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'http://127.0.0.1:43124/external',
      { Accept: '*/*' },
    )).toEqual({ Accept: '*/*' });
  });

  it('attests only its own placement WebSocket authority', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup, { placementBridge: true });
    const supplied = { 'X-Redeven-Bridge-Authority': '127.0.0.1:11111' };
    const headers = (url: string) => desktopPrivateBridgeRequestHeaders(transport, localStartup, url, supplied);
    expect(headers('ws://127.0.0.1:43123/flowersec/v5/direct')['X-Redeven-Bridge-Authority']).toBe('127.0.0.1:43123');
    expect(headers('ws://127.0.0.1:43124/flowersec/v5/direct')).toEqual({});
    expect(headers('http://127.0.0.1:43123/api/local/runtime')).not.toHaveProperty('X-Redeven-Bridge-Authority');
  });

  it('does not inject authorization for non-private transports', () => {
    const remoteTarget: DesktopSessionTarget = {
      ...localTarget,
      session_key: 'env:remote:remote_desktop',
      route: 'remote_desktop',
    };
    const transport = resolveDesktopSessionTransport(remoteTarget, {
      ...localStartup,
      local_ui_url: 'https://provider.example.invalid/',
    });
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'https://provider.example.invalid/',
      { Accept: '*/*' },
    )).toEqual({ Accept: '*/*' });
  });

  it('binds an isolated Web Service partition to its exact private origin', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    const scope = { webServiceForwardID: 'demo' };
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'http://pf-demo.localhost:43123/assets/app.js',
      { Accept: '*/*' },
      scope,
    )).toEqual({
      Accept: '*/*',
      'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token,
    });
    expect(desktopPrivateBridgeRequestHeaders(
      transport,
      localStartup,
      'ws://pf-demo.localhost:43123/socket',
      { Upgrade: 'websocket' },
      scope,
    )).toEqual({
      Upgrade: 'websocket',
      'X-Redeven-Desktop-Bridge-Token': localStartup.local_ui_bridge_token,
    });
    for (const url of [
      'http://127.0.0.1:43123/_redeven_proxy/api/forwards',
      'http://pf-other.localhost:43123/',
      'http://pf-demo.localhost:43124/',
      'https://pf-demo.localhost:43123/',
    ]) {
      expect(desktopPrivateBridgeRequestHeaders(
        transport,
        localStartup,
        url,
        { Accept: '*/*' },
        scope,
      )).toEqual({ Accept: '*/*' });
    }
  });
});


describe('Tessiven native source attribution', () => {
  const source = 'a'.repeat(72);
  const header = 'X-Redeven-Tessiven-Source';
  it('binds only a trusted Env App request to its exact private origin', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    const scope = { tessivenSource: source, trustedEnvAppFrame: true };
    for (const path of ['/api/local/direct/connect_artifact', '/_redeven_proxy/api/tessiven/runtimes']) {
      expect(desktopPrivateBridgeRequestHeaders(transport, localStartup,
        `http://127.0.0.1:43123${path}`, { [header]: 'spoofed' }, scope)[header]).toBe(source);
    }
  });
  it('strips renderer declarations from unrelated origins, frames and transports', () => {
    const transport = resolveDesktopSessionTransport(localTarget, localStartup);
    for (const [url, scope] of [
      ['http://127.0.0.1:43124/api/local/direct/connect_artifact', { tessivenSource: source, trustedEnvAppFrame: true }],
      ['http://127.0.0.1:43123/api/local/direct/connect_artifact', { tessivenSource: source }],
      ['http://pf-demo.localhost:43123/', { tessivenSource: source, trustedEnvAppFrame: true, webServiceForwardID: 'demo' }],
      ['http://127.0.0.1:43123/pf/demo/', { tessivenSource: source, trustedEnvAppFrame: true }],
    ] as const) {
      const headers = desktopPrivateBridgeRequestHeaders(transport, localStartup, url, { [header]: 'spoofed' }, scope);
      expect(Object.keys(headers).some(key => key.toLowerCase() === header.toLowerCase())).toBe(false);
    }
    const external = { ...transport, kind: 'external_local_ui' as const };
    expect(desktopPrivateBridgeRequestHeaders(external, localStartup, transport.entryURL,
      { [header]: 'spoofed' }, { tessivenSource: source, trustedEnvAppFrame: true })[header]).toBeUndefined();
  });
});

it('admits ChatGPT locality only for native local Env App frames and strips renderer claims', () => {
  const transport = resolveDesktopSessionTransport(localTarget, localStartup);
  const url = 'http://127.0.0.1:43123/_redeven_proxy/api/settings';
  const forged = { 'x-redeven-host-access': 'local_host' };
  expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, { trustedEnvAppFrame: true }))
    .not.toHaveProperty('x-redeven-host-access');
  expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, { trustedEnvAppFrame: true }))
    .not.toHaveProperty('X-Redeven-Host-Access');
  expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, { trustedEnvAppFrame: true, verifiedLocalHost: true }))
    .toHaveProperty('X-Redeven-Host-Access', 'local_host');
  expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, { verifiedLocalHost: true }))
    .not.toHaveProperty('X-Redeven-Host-Access');
  expect(desktopPrivateBridgeRequestHeaders(transport, localStartup, url, forged, { trustedEnvAppFrame: true, verifiedLocalHost: true, webServiceForwardID: 'web' }))
    .not.toHaveProperty('X-Redeven-Host-Access');
});
