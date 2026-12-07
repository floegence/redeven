import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const origin = new URL(process.argv[2]);
const browser = process.env.REDEVEN_PLACEMENT_BROWSER_ENGINE === 'webkit'
  ? await webkit.launch()
  : await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    globalThis.redevenDesktopSessionContext = {
      getSnapshot: () => ({
        local_environment_id: 'placement-test', renderer_storage_scope_id: 'placement-test',
        target_kind: 'ssh_environment', target_route: 'remote_desktop', session_source: 'ssh_environment',
        document_transport: 'desktop_private_bridge_v2',
      }),
      notifyAppReady: ({ state }) => { globalThis.placementReady = state; },
    };
  });
  const statuses = [];
  page.on('response', response => {
    const pathname = new URL(response.url()).pathname;
    if (pathname.startsWith('/api/local/direct/')) statuses.push([pathname, response.status()]);
  });
  let upgraded = false;
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    if (url.host === origin.host && url.pathname === '/flowersec/v5/direct') upgraded = true;
  });
  await page.goto(new URL('/_redeven_proxy/env/', origin).href, { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => Boolean(globalThis.placementReady), undefined, { timeout: 15000 });
  } catch (cause) {
    throw new Error(`Env App did not report readiness. Admission responses ${JSON.stringify(statuses)}`, { cause });
  }
  assert.equal(await page.evaluate(() => globalThis.placementReady), 'runtime_connected');
  assert.equal(upgraded, true);
} finally {
  await browser.close();
}
