import { gatewayAttachment, gatewaySnapshot } from '../testSupport/gatewayAttachments';
import http from 'node:http';
import net from 'node:net';
import { startRuntimePlacementLoopbackProxy } from './runtimePlacementLoopbackProxy';
import { requestRuntimeFlowerHTTP } from './runtimeFlowerHTTP';

import { afterEach, describe, expect, it } from 'vitest';

import type { DesktopRuntimeControlEndpoint } from '../shared/runtimeControl';
import {
  connectCloudLink,
  manageRuntimeGateway,
  manageRuntimeCloud,
  getCloudLinkStatus,
  RuntimeControlError,
  runtimeControlServiceURL,
  getRuntimeAccessSettings,
  saveRuntimeAccessSettings,
  parseRuntimeAccessSettings,
} from './runtimeControlClient';

type TestServer = Readonly<{
  origin: string;
  requests: readonly http.IncomingMessage[];
  bodies: readonly string[];
  rawBodies: readonly Buffer[];
  close: () => Promise<void>;
}>;

const servers: TestServer[] = [];

function endpoint(baseURL: string): DesktopRuntimeControlEndpoint {
  return {
    protocol_version: 'redeven-runtime-control-v1',
    base_url: baseURL,
    token: 'runtime-control-token',
  };
}

async function startServer(
  respond: (request: http.IncomingMessage, body: string, response: http.ServerResponse) => void,
): Promise<TestServer> {
  const requests: http.IncomingMessage[] = [];
  const bodies: string[] = [];
  const rawBodies: Buffer[] = [];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on('end', () => {
      const rawBody = Buffer.concat(chunks);
      const body = rawBody.toString('utf8');
      requests.push(request);
      bodies.push(body);
      rawBodies.push(rawBody);
      respond(request, body, response);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('test server did not expose a TCP port');
  }
  const fixture: TestServer = {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    bodies,
    rawBodies,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  servers.push(fixture);
  return fixture;
}

function cloudLinkResponse(): unknown {
  return {
    ok: true,
    data: {
      linked: true,
      runtime_service: {
        effective_run_mode: 'local',
        remote_enabled: true,
        capabilities: {
          cloud_link: {
            supported: true,
            bind_method: 'runtime_control_v1',
          },
        },
        bindings: {
          cloud_link: {
            state: 'linked',
            cloud_origin: 'https://provider.example.invalid',
            cloud_id: 'provider-1',
            env_public_id: 'env-1',
            binding_generation: 1,
            remote_enabled: true,
          },
        },
      },
    },
  };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('runtimeControlClient', () => {
  it('sends explicit Gateway targets and isolates Cloud consent from pairing confirmation', async () => {
    const membership = gatewayAttachment({gateway_id:'one',attachment_id:'member-one'});
    const server = await startServer((_request, _body, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ ok: true, data: gatewaySnapshot([membership]) }));
    });
    const control = endpoint(server.origin);
    expect((await manageRuntimeGateway(control, 'status')).attachments).toEqual([membership]);
    await manageRuntimeGateway(control, 'leave', undefined, 'one', false);
    await manageRuntimeGateway(control, 'leave', undefined, 'one', true);
    await manageRuntimeGateway(control, 'join', 'a'.repeat(43));
    expect(server.requests.map(request => request.url)).toEqual(['/v2/gateway/status', '/v2/gateway/leave', '/v2/gateway/leave', '/v2/gateway/join']);
    expect(server.bodies.slice(1).map(body => JSON.parse(body))).toEqual([
      { gateway_id: 'one' }, { gateway_id: 'one', route_impact_acknowledged: true },
      { preview_id: 'a'.repeat(43) },
    ]);
    await expect(manageRuntimeGateway(control, 'join')).rejects.toMatchObject({ code: 'GATEWAY_JOIN_INVALID' });
    expect(server.requests).toHaveLength(4);
  });
  it('rejects legacy aggregates and contradictory observations before rendering', async () => {
    const current = gatewaySnapshot([gatewayAttachment()]);
    const malformed = [
      {joined:true,phase:'joined',memberships:[]},
      {...current,counts:{...current.counts,connected:0}},
      {...current,runtime_running:false},
      {...current,attachments:[...current.attachments,...current.attachments]},
      gatewaySnapshot([gatewayAttachment({connection_state:'unknown'})]),
      gatewaySnapshot([gatewayAttachment({endpoints:[{endpoint_id:'bad',address:'http://gateway.example',scope:'lan',priority:0}]})]),
    ];
    let body: unknown = current;
    const server = await startServer((_request,_body,response)=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,data:body}));});
    for (const invalid of malformed) {
      body=invalid;
      await expect(manageRuntimeGateway(endpoint(server.origin),'status')).rejects.toMatchObject({code:'GATEWAY_JOIN_INVALID_RESPONSE'});
    }
    body=gatewaySnapshot([gatewayAttachment({connection_state:'stopped',phase:'runtime_stopped'})],false);
    expect(await manageRuntimeGateway(endpoint(server.origin),'status')).toEqual(body);
  });
  it('uses one typed route operation across preflight, query, commit and cancellation',async()=>{
    const operationID='a'.repeat(43);
    const operation={operation_id:operationID,association_revision:1,expected_route_revision:3,selection:{kind:'direct'},state:'awaiting_confirmation',expires_at_unix_ms:Date.now()+60000};
    const server=await startServer((_request,_body,response)=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,data:operation}));});
    await manageRuntimeCloud(endpoint(server.origin),{operation:'preflight',operation_id:operationID,expected_route_revision:3,selection:{kind:'direct'}});
    for(const action of ['query','commit','cancel'] as const) await manageRuntimeCloud(endpoint(server.origin),{operation:action,operation_id:operationID});
    expect(server.requests.map(r=>[r.method,r.url])).toEqual([['POST','/v2/cloud/route/preflight'],['GET',`/v2/cloud/route/operations/${operationID}`],['POST','/v2/cloud/route/commit'],['DELETE',`/v2/cloud/route/operations/${operationID}`]]);
    expect(JSON.parse(server.bodies[2]!)).toEqual({operation_id:operationID,confirmed:true});
  });

  it('reads workspace access on the owner channel and writes only against its preview', async () => {
    const preview = {version: 'a'.repeat(64), mode: 'read', plugins: false, can_grant: true, cloud_origin: 'https://cloud.example', binding: {
      public_id: 'binding', namespace_public_id: 'team', owner_kind: 'namespace', owner_public_id: 'team', cloud_id: 'cloud', runtime_public_id: 'runtime', env_public_id: 'env', generation: 7}};
    let reply: unknown = preview;
    const server = await startServer((_request, _body, response) => { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ok: true, data: reply})); });
    const control = endpoint(server.origin);
    expect(await manageRuntimeCloud(control, {operation: 'get_workspace_access'})).toEqual({flower_workspace_access: preview});
    const write = {operation: 'set_workspace_access', mode: 'off', plugins: true, expected_version: preview.version} as const;
    await expect(manageRuntimeCloud(control, write)).rejects.toMatchObject({code: 'FLOWER_ACCESS_INVALID_RESPONSE'});
    reply = {...preview, mode: 'off', plugins: true, version: 'b'.repeat(64)};
    expect(await manageRuntimeCloud(control, write)).toEqual({flower_workspace_access: reply});
    expect(JSON.parse(server.bodies[2]!)).toEqual({mode: 'off', plugins: true, expected_version: preview.version});
    expect(server.requests.map(entry => entry.method)).toEqual(['GET', 'POST', 'POST']);
    expect(server.requests.every(entry => entry.url === '/v2/cloud/flower-workspace' && entry.headers.authorization === 'Bearer runtime-control-token')).toBe(true);
    for (const invalid of [{...preview, version: ''}, {...preview, private_key: 'unexpected'}, {...preview, binding: {...preview.binding, generation: 0}}]) {
      reply = invalid;
      await expect(manageRuntimeCloud(control, {operation: 'get_workspace_access'})).rejects.toMatchObject({code: 'FLOWER_ACCESS_INVALID_RESPONSE'});
    }
  });

  it('reads and saves server access only with the private control credential', async () => {
    const saved = {local_ui_bind: '0.0.0.0:23998', local_ui_protocol: 'http', local_ui_password_configured: true, restart_required: true, runtime_started_at_unix_ms: 1778751234567};
    const server = await startServer((_request, _body, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ok: true, data: {...saved, local_ui_password: 'must-not-project', bridge_token: 'must-not-project'}}));
    });
    const control = endpoint(server.origin + '/');
    expect(await getRuntimeAccessSettings(control)).toEqual(saved);
    expect(await saveRuntimeAccessSettings(control, {local_ui_bind: saved.local_ui_bind, local_ui_protocol: 'http', local_ui_password: 'new-secret', local_ui_password_mode: 'replace', auto_runtime_probe_enabled: false})).toEqual(saved);
    expect(server.requests.map((request) => request.method)).toEqual(['GET', 'PUT']);
    expect(server.requests.every((request) => request.headers.authorization === 'Bearer runtime-control-token')).toBe(true);
    expect(server.requests.every((request) => request.url === '/v2/runtime/access')).toBe(true);
    expect(JSON.parse(server.bodies[1]!)).toEqual({local_ui_bind: saved.local_ui_bind, local_ui_protocol: 'http', local_ui_password_mode: 'replace', local_ui_password: 'new-secret'});
  });

  it('isolates access reads and writes from pooled Local UI bridge connections on the same origin', async () => {
    const saved = { local_ui_bind: 'localhost:23998', local_ui_protocol: 'http' as const, local_ui_password_configured: false };
    const localUI = await startServer((request, _body, response) => {
      if (request.headers['x-redeven-desktop-bridge-token'] !== 'private-ui-token') {
        response.writeHead(401, { 'Content-Type': 'text/plain' });
        response.end('Desktop-only Local UI bridge; open this Environment from Desktop');
        return;
      }
      response.end(JSON.stringify({ ok: true }));
    });
    const control = await startServer((request, _body, response) => {
      expect(request.headers.authorization).toBe('Bearer runtime-control-token');
      expect(request.headers['x-redeven-desktop-bridge-token']).toBeUndefined();
      response.end(JSON.stringify({ ok: true, data: saved }));
    });
    const surfaces: string[] = [];
    const proxy = await startRuntimePlacementLoopbackProxy({
      openStream(surface) {
        surfaces.push(surface);
        const origin = new URL(surface === 'runtime_control' ? control.origin : localUI.origin);
        const socket = net.createConnection(Number(origin.port), origin.hostname);
        return {
          id: `${surface}-${surfaces.length}`,
          onData: listener => { socket.on('data', listener); },
          onClose: listener => { socket.once('end', listener); },
          onError: listener => { socket.on('error', listener); },
          write: chunk => new Promise<void>((resolve, reject) => socket.write(chunk, error => error ? reject(error) : resolve())),
          closeWrite: async () => { socket.end(); },
          close: async () => { socket.destroy(); },
        };
      },
    });
    const requestLocalUI = () => requestRuntimeFlowerHTTP(new URL('/api/local/runtime/health', proxy.url),
      { method: 'GET', path: '/api/local/runtime/health' }, { headers: { 'X-Redeven-Desktop-Bridge-Token': 'private-ui-token' } });
    try {
      expect((await requestLocalUI()).status).toBe(200);
      // Let Node return this socket to its real shared keep-alive pool.
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(Object.values(http.globalAgent.freeSockets).some(sockets => sockets?.some(socket => socket.remotePort === proxy.port))).toBe(true);
      const managed = endpoint(new URL('__redeven_runtime_control/', proxy.url).href);
      expect(await getRuntimeAccessSettings(managed)).toEqual(saved);
      expect(await saveRuntimeAccessSettings(managed, { ...saved, local_ui_password: '', local_ui_password_mode: 'keep', auto_runtime_probe_enabled: true })).toEqual(saved);
      expect((await requestLocalUI()).status).toBe(200);
      expect(await getRuntimeAccessSettings(managed)).toEqual(saved);
      expect(control.requests.map(request => [request.method, request.url])).toEqual([
        ['GET', '/v2/runtime/access'], ['PUT', '/v2/runtime/access'], ['GET', '/v2/runtime/access'],
      ]);
      expect(localUI.requests.map(request => request.url)).toEqual(['/api/local/runtime/health', '/api/local/runtime/health']);
      expect(surfaces).toContain('runtime_control');
    } finally { await proxy.close(); }
  });

  it('defaults missing protocols to HTTP, preserves HTTPS, and rejects unknown protocols', () => {
    expect(parseRuntimeAccessSettings({local_ui_bind: 'localhost:23998', local_ui_password_configured: false}).local_ui_protocol).toBe('http');
    expect(parseRuntimeAccessSettings({local_ui_bind: 'localhost:23998', local_ui_password_configured: false, local_ui_protocol: 'https'}).local_ui_protocol).toBe('https');
    expect(() => parseRuntimeAccessSettings({local_ui_bind: 'localhost:23998', local_ui_password_configured: false, local_ui_protocol: 'ftp'})).toThrow();
  });
  it('resolves runtime-control API routes relative to a service root with a path prefix', async () => {
    const server = await startServer((_request, _body, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(cloudLinkResponse()));
    });

    const result = await connectCloudLink(endpoint(`${server.origin}/__redeven_runtime_control/`), {
      cloud_origin: 'https://provider.example.invalid',
      cloud_id: 'provider-1',
      env_public_id: 'env-1',
      runtime_link_ticket: 'ticket-1',
    });

    expect(result.binding.state).toBe('linked');
    expect(server.requests[0]?.url).toBe('/__redeven_runtime_control/v2/cloud-link/connect');
    expect(server.requests[0]?.headers.authorization).toBe('Bearer runtime-control-token');
    expect(JSON.parse(server.bodies[0] ?? '{}')).toMatchObject({
      cloud_id: 'provider-1',
      env_public_id: 'env-1',
    });
  });

  it('treats a base URL without trailing slash as the runtime-control service root', async () => {
    const server = await startServer((_request, _body, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(cloudLinkResponse()));
    });

    await getCloudLinkStatus(endpoint(`${server.origin}/__redeven_runtime_control`));

    expect(server.requests[0]?.url).toBe('/__redeven_runtime_control/v2/cloud-link');
  });

  it('resolves ordinary loopback runtime-control roots without adding a bridge prefix', () => {
    expect(runtimeControlServiceURL(
      endpoint('http://127.0.0.1:43124/'),
      'v2/cloud-link/disconnect',
    ).toString()).toBe('http://127.0.0.1:43124/v2/cloud-link/disconnect');
  });

  it('rejects routes that would escape the runtime-control service root', () => {
    expect(() => runtimeControlServiceURL(
      endpoint('http://127.0.0.1:43124/__redeven_runtime_control/'),
      '/v2/cloud-link' as never,
    )).toThrow(RuntimeControlError);
    expect(() => runtimeControlServiceURL(
      endpoint('http://127.0.0.1:43124/__redeven_runtime_control/'),
      'https://example.invalid/v2/cloud-link' as never,
    )).toThrow(RuntimeControlError);
  });

  it.each([401, 403])('keeps genuine control authorization failure %s without retrying another surface', async status => {
    const server = await startServer((_request, _body, response) => {
      response.writeHead(status, { 'Content-Type': 'text/plain' });
      response.end('Control credential rejected');
    });
    await expect(getRuntimeAccessSettings(endpoint(server.origin))).rejects.toMatchObject({
      statusCode: status, code: 'RUNTIME_CONTROL_HTTP_ERROR',
      message: `Runtime control returned HTTP ${status}: Control credential rejected`,
    });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]?.url).toBe('/v2/runtime/access');
  });

  it('returns a structured HTTP error when runtime-control responds with non-JSON failure text', async () => {
    const server = await startServer((_request, _body, response) => {
      response.writeHead(404, { 'Content-Type': 'text/plain' });
      response.end('404 page not found\n');
    });

    await expect(getCloudLinkStatus(endpoint(`${server.origin}/__redeven_runtime_control/`)))
      .rejects.toMatchObject({
        code: 'RUNTIME_CONTROL_HTTP_ERROR',
        statusCode: 404,
        message: 'Runtime control returned HTTP 404: 404 page not found',
      });
  });

  it('keeps runtime-control envelope errors instead of replacing them with transport errors', async () => {
    const server = await startServer((_request, _body, response) => {
      response.writeHead(409, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({
        ok: false,
        error: {
          code: 'CLOUD_LINK_BUSY',
          message: 'Runtime has active work.',
        },
      }));
    });

    await expect(getCloudLinkStatus(endpoint(server.origin)))
      .rejects.toMatchObject({
        code: 'CLOUD_LINK_BUSY',
        statusCode: 409,
        message: 'Runtime has active work.',
      });
  });

  it('reports non-JSON success responses as invalid runtime-control protocol responses', async () => {
    const server = await startServer((_request, _body, response) => {
      response.writeHead(200, { 'Content-Type': 'text/plain' });
      response.end('ok');
    });

    await expect(getCloudLinkStatus(endpoint(server.origin)))
      .rejects.toMatchObject({
        code: 'RUNTIME_CONTROL_INVALID_RESPONSE',
        statusCode: 200,
        message: 'Runtime control returned a non-JSON response.',
      });
  });
});
