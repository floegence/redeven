import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { afterEach, expect, it } from 'vitest';
import { createLocalAppearanceRequest } from './localAppearanceRequest';
import { runtimeFlowerPrivateBridgeHeaders } from './runtimeFlowerHTTP';
import { DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER } from './desktopPrivateBridge';

const selection = { section: 'shell', revision: 0, selection: { field: 'dark', name: 'nord' } } as const;
let close: (() => Promise<void>) | undefined;
afterEach(async () => { await close?.(); });

async function fixture(placement = false) {
  const token = randomBytes(32).toString('base64url');
  const writes = [] as unknown[];
  let afterRequest = () => {};
  const server = createServer(async (req, res) => {
    if (req.headers[DESKTOP_PRIVATE_BRIDGE_TOKEN_HEADER.toLowerCase()] !== token || req.url !== '/_redeven_proxy/api/personal-ui/client/desktop') {
      res.writeHead(403).end(); return;
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      writes.push(JSON.parse(Buffer.concat(chunks).toString()));
    }
    afterRequest();
    res.end(JSON.stringify({ ok: true, data: writes.length ? { shell: { revision: 1, value: { dark: 'nord' } } } : {} }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  close = async () => { const closed = once(server, 'close'); server.close(); server.closeAllConnections(); await closed; };
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing private endpoint');
  const record = { environment_id: 'local', runtime_handle: {}, session: placement ? {} : undefined,
    startup: { local_ui_url: '', local_ui_urls: [], local_ui_bridge_url: `http://127.0.0.1:${address.port}`, local_ui_bridge_token: token } };
  let beforeHeaders = () => {};
  const request = createLocalAppearanceRequest(async () => ({ record: { ...record, startup: { ...record.startup } } }), async target => {
    beforeHeaders(); return runtimeFlowerPrivateBridgeHeaders(target.record.startup);
  }, new Map());
  return { request, record, writes, duringHeaders: (action: () => void) => { beforeHeaders = action; }, duringReply: (action: () => void) => { afterRequest = action; } };
}

it.each([false, true])('preserves one confirmed write across refreshed health records (placement: %s)', async placement => {
  const { request, writes, record } = await fixture(placement);
  const { owner } = await request();
  expect(await request(selection, owner)).toMatchObject({ entry: { revision: 1, value: { dark: 'nord' } } });
  expect((await request(undefined, owner)).owner).toBe(owner);
  if (placement) record.session = {}; else record.runtime_handle = {};
  await expect(request(selection, owner)).rejects.toThrow('appearance:changed');
  expect(writes).toEqual([selection]);
});

it('does not submit after a credential rotation during header resolution', async () => {
  const { request, record, duringHeaders, writes } = await fixture();
  const { owner } = await request();
  duringHeaders(() => { record.startup.local_ui_bridge_token = randomBytes(32).toString('base64url'); });
  await expect(request(selection, owner)).rejects.toThrow('appearance:changed');
  expect(writes).toEqual([]);
});

it('does not confirm a late reply against a replacement connection', async () => {
  const { request, record, duringReply, writes } = await fixture();
  const { owner } = await request();
  duringReply(() => { record.runtime_handle = {}; });
  await expect(request(selection, owner)).rejects.toThrow('not confirmed');
  await expect(request(undefined, owner)).rejects.toThrow('appearance:changed');
  expect(writes).toEqual([selection]);
});
