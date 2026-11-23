import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [cdp, packagePath, certPath, keyPath, reportRoot] = process.argv.slice(2);
assert.ok(cdp && packagePath && certPath && keyPath && reportRoot,
  'usage: node smoke_desktop_plugin_download_resume.mjs <CDP URL> <Weather package> <trusted loopback cert> <key> <report dir>');
const { chromium, expect } = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url))('playwright/test');
const offset = 4 * 1024 * 1024;
const total = (await stat(packagePath)).size;
assert.ok(total > offset * 2, 'use a Weather fixture larger than 8 MiB');
await mkdir(reportRoot, { recursive: true });
const etag = '"weather-resume-v1"';
const requests = [];
const interrupt = Promise.withResolvers();
const reconnect = Promise.withResolvers();
const finish = Promise.withResolvers();
const server = createServer({ cert: await readFile(certPath), key: await readFile(keyPath) }, (request, response) => {
  if (request.method !== 'GET' || request.url !== '/weather.redevplugin') {
    response.writeHead(404).end();
    return;
  }
  const range = request.headers.range ?? null;
  const validator = request.headers['if-range'] ?? null;
  requests.push({ range, validator });
  const send = async () => {
    if (requests.length === 1 && range === null) {
      response.writeHead(200, { ETag: etag, 'Content-Length': total });
      for await (const chunk of createReadStream(packagePath, { end: offset - 1 })) {
        if (!response.write(chunk)) await once(response, 'drain');
      }
      await interrupt.promise;
      response.destroy();
      return;
    }
    if (requests.length !== 2 || range !== `bytes=${offset}-` || validator !== etag) {
      response.writeHead(416).end();
      return;
    }
    await reconnect.promise;
    response.writeHead(206, { ETag: etag, 'Content-Length': total - offset, 'Content-Range': `bytes ${offset}-${total - 1}/${total}` });
    for await (const chunk of createReadStream(packagePath, { start: offset, end: offset * 2 - 1 })) {
      if (!response.write(chunk)) await once(response, 'drain');
    }
    await finish.promise;
    createReadStream(packagePath, { start: offset * 2 }).on('error', error => response.destroy(error)).pipe(response);
  };
  send().catch(error => response.destroy(error));
});

let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.connectOverCDP(cdp, { timeout: 15000 });
  const pages = () => browser.contexts().flatMap(context => context.pages());
  const envPage = () => pages().find(page => new URL(page.url()).pathname.includes('/_redeven_proxy/env/'));
  if (!envPage()) {
    const welcome = pages().find(page => !page.url().startsWith('devtools:'));
    await welcome.getByRole('button', { name: 'Open window', exact: true }).click();
    await expect.poll(() => Boolean(envPage()), { timeout: 60000 }).toBe(true);
  }
  const page = envPage();
  page.setDefaultTimeout(15000);
  const add = page.locator('[data-plugin-center-install-external]');
  const plugins = page.locator('[aria-controls="redeven-plugin-switcher"], [data-workbench-dock-action="plugins"]').or(page.getByRole('button', { name: 'Plugins', exact: true })).filter({ visible: true }).first();
  await add.or(plugins).filter({ visible: true }).first().waitFor({ timeout: 60000 });
  if (!await add.isVisible()) {
    await plugins.click();
    const center = page.locator('[data-plugin-center-market-action]').filter({ visible: true }).first();
    await add.or(center).filter({ visible: true }).first().waitFor();
    if (!await add.isVisible()) await center.click();
  }
  await add.click();
  await page.getByText('Install from source', { exact: true }).last().click();
  const dialog = page.getByRole('dialog').last();
  await dialog.locator('[data-external-plugin-source-input]').fill(`https://127.0.0.1:${server.address().port}/weather.redevplugin`);
  await delay(500);
  assert.equal(requests.length, 0, 'entering a URL must not fetch the package');
  await dialog.getByRole('button', { name: 'Get package', exact: true }).click();
  const meter = dialog.locator('progress');
  const fraction = () => meter.evaluate(element => element.value / element.max);
  await expect.poll(fraction, { timeout: 15000 }).toBe(offset / total);
  await dialog.locator('[data-plugin-download-hide]').click();
  const card = page.locator('[data-plugin-transfer-open="external-source"]');
  if (!await card.isVisible()) await page.locator('[role="tab"][id$="-tab-installed"]').click();
  interrupt.resolve();
  await expect(card).toContainText('Reconnecting', { timeout: 15000 });
  await card.click();
  await expect.poll(fraction).toBe(offset / total);
  await dialog.screenshot({ path: path.join(reportRoot, 'reconnecting.png') });
  reconnect.resolve();
  await expect.poll(fraction, { timeout: 15000 }).toBe(2 * offset / total);
  await dialog.screenshot({ path: path.join(reportRoot, 'resumed.png') });
  finish.resolve();
  await expect(dialog.locator('[data-external-plugin-review]')).toBeVisible({ timeout: 60000 });
  await expect(dialog.locator('[data-external-plugin-identity]')).toContainText('Weather');
  await expect(dialog.getByRole('button', { name: 'Install and allow', exact: true })).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Network client', exact: true }).uncheck();
  await expect(dialog.getByRole('button', { name: 'Install plugin', exact: true })).toBeVisible();
  assert.deepEqual(requests, [{ range: null, validator: null }, { range: `bytes=${offset}-`, validator: etag }]);
  await dialog.screenshot({ path: path.join(reportRoot, 'review.png') });
  await writeFile(path.join(reportRoot, 'qualification.json'), JSON.stringify({ total, offset, resumed: 2 * offset, requests, review: await dialog.innerText() }, null, 2));
} catch (error) {
  const page = browser?.contexts().flatMap(context => context.pages()).find(candidate => new URL(candidate.url()).pathname.startsWith('/_redeven_proxy/env/'));
  if (page) await page.screenshot({ path: path.join(reportRoot, 'failed-window.png'), timeout: 5000 }).catch(() => {});
  throw error;
} finally {
  interrupt.resolve();
  reconnect.resolve();
  finish.resolve();
  server.close();
  server.closeAllConnections();
  await browser?.close();
}
