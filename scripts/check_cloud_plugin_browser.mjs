import assert from 'node:assert/strict';
import path from 'node:path';
import { json } from 'node:stream/consumers';
import { build } from '../internal/envapp/ui_src/node_modules/esbuild/lib/main.js';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';

const fixture = await json(process.stdin);
const parent = new URL(fixture.parent);
assert.equal(parent.hostname, 'env-fixture.dev.redeven-sandbox.test');
const ui = path.resolve(import.meta.dirname, '../internal/envapp/ui_src');
const bundle = await build({ stdin: { contents: `export { PluginPlatformClient, PluginSurfaceSlot, createPluginSurfaceScope, createReDevPluginSurfaceTransport } from '@floegence/redevplugin-ui'`, resolveDir: ui }, bundle: true, format: 'iife', globalName: 'Platform', write: false });
const browser = process.env.REDEVEN_LOCAL_CHROMIUM_WS
  ? await chromium.connectOverCDP(process.env.REDEVEN_LOCAL_CHROMIUM_WS)
  : await chromium.launch({ chromiumSandbox: true, args: ['--host-resolver-rules=MAP *.dev.redeven-sandbox.test 127.0.0.1'] });
try {
  const page = await browser.newPage();
  await page.goto(parent.origin);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(session => {
    const authenticatedFetch = (input, init) => {
      const headers = new Headers(init.headers);
      headers.set('X-Test-Session', session);
      headers.set('X-ReDevPlugin-CSRF', 'redeven-env-v1');
      return fetch(input, { ...init, headers });
    };
    const client = new Platform.PluginPlatformClient({ fetch: authenticatedFetch, surfaceScope: Platform.createPluginSurfaceScope(), surfaceTransport: Platform.createReDevPluginSurfaceTransport({ fetch: authenticatedFetch }) });
    window.openFixture = async ({ plugin_instance_id, expected_management_revision }) => {
      const slot = Platform.PluginSurfaceSlot.create({ stage: document.querySelector('main') });
      const host = await client.openSurfaceInSlot(slot, { plugin_instance_id, surface_id: 'panel', expected_management_revision });
      window.closeFixture = () => slot.requestClose().then(() => slot.dispose());
      return new URL(host.element.src).origin;
    };
  }, fixture.session);
  const seen = new Set();
  for (const installed of [...fixture.cases, fixture.cases[0]]) {
    const origin = await page.evaluate(installed => window.openFixture(installed), installed);
    assert.ok(!seen.has(origin));
    seen.add(origin);
    const button = page.frameLocator('main iframe').getByRole('button');
    assert.equal(await button.textContent(), installed.name);
    await button.click();
    assert.equal(await button.textContent(), 'clicked');
    const frame = page.frames().find(candidate => new URL(candidate.url()).origin === origin);
    const navigated = page.waitForEvent('framenavigated', { predicate: candidate => candidate === frame });
    await frame.evaluate(() => location.reload());
    await navigated;
    await page.frameLocator('main iframe').getByRole('button', { name: installed.name, exact: true }).waitFor();
    await button.click();
    assert.equal(await button.textContent(), 'clicked');
    await page.evaluate(() => window.closeFixture());
    console.log(`Opened, clicked, reloaded and closed ${installed.name} on a distinct verified HTTPS origin`);
  }
} finally { await browser.close(); }
