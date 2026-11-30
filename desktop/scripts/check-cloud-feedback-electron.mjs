import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { runtimeGatewayBackgroundProbeFixture } from '../dist/testSupport/runtimeGatewayBackgroundProbeFixture.js';
import { DESKTOP_LAUNCHER_SNAPSHOT_UPDATED_CHANNEL as channel } from '../dist/shared/desktopLauncherIPC.js';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const output = await mkdtemp(path.join(tmpdir(), 'redeven-cloud-feedback-evidence-'));
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 120000, reportFile: path.join(output, 'lifecycle.json') });
await session.run(async () => {
  const state = await mkdtemp(path.join(tmpdir(), 'redeven-cloud-feedback-'));
  await session.directory(state);
  await mkdir(output, { recursive: true });
  const app = await session.launchElectron(_electron, { executablePath: electron, cwd: desktop,
    args: [desktop, `--user-data-dir=${state}/user-data`, '--lang=zh-CN'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, REDEVEN_DESKTOP_AUTO_START_RUNTIME: '0',
      REDEVEN_STATE_ROOT: state, REDEVEN_DESKTOP_USER_DATA_ROOT: `${state}/user-data`, REDEVEN_DESKTOP_CACHE_ROOT: `${state}/cache`,
      REDEVEN_DESKTOP_TEMP_ROOT: `${state}/temp`, REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT: `${state}/bundle` } });
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.locator('[data-owner-id]').first().waitFor();
  const { snapshot } = await runtimeGatewayBackgroundProbeFixture('ssh');
  const data = snapshot();
  const original = await page.evaluate(() => window.redevenDesktopLauncher.getSnapshot());
  data.snapshot_generation = original.snapshot_generation;
  let revision = Math.max(original.snapshot_revision ?? 0, Date.now());
  const env = data.environments[0];
  env.runtime_service.bindings = { ...env.runtime_service.bindings, cloud_link: {
    state: 'linked', remote_enabled: true, cloud_origin: 'https://cloud.example', cloud_id: 'fixture', env_public_id: 'env_fixture',
    cloud: { enabled: true, association_revision: 1, approval_state: 'approved', connection_state: 'connecting', route: { kind: 'direct' }, route_revision: 1 } } };
  const window = await app.browserWindow(page);
  const publish = () => window.evaluate((win, { channel, data }) => win.webContents.send(channel, data),
    { channel, data: { ...data, snapshot_revision: ++revision } });
  const drawer = page.locator('.redeven-runtime-cloud-drawer');
  const indicator = drawer.locator('[data-floe-status-indicator] button');
  const bounds = () => drawer.locator('.redeven-runtime-cloud-detail, .redeven-runtime-cloud-path').evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, width, height];
  }));
  for (const width of [1280, 640]) {
    await window.evaluate((win, width) => { win.setMinimumSize(320, 480); win.setContentSize(width, 800); }, width);
    await publish(); await page.locator('[data-runtime-cloud-row]').click();
    await drawer.waitFor(); await page.evaluate(() => document.fonts.ready);
    // Wait for the drawer's animated ancestors and native window resize.
    await drawer.locator('.redeven-runtime-cloud-detail').first().click({ trial: true });
    await drawer.evaluate(async el => {
      for (let node = el; node; node = node.parentElement) await Promise.all(node.getAnimations().map(a => a.finished));
    });
    const before = await bounds(); assert.ok(before.length >= 4);
    env.runtime_service.bindings.cloud_link.cloud.association_revision++;
    await publish(); await indicator.waitFor();
    assert.deepEqual(await bounds(), before, 'announcing feedback must not move facts');
    await indicator.focus(); await page.keyboard.press('Enter');
    const details = page.locator('[data-floe-status-details]');
    await details.waitFor(); const verify = details.getByRole('button');
    assert.equal(await verify.count(), 1); assert.equal(await verify.isEnabled(), true);
    assert.deepEqual(await bounds(), before, 'opening details must not move facts');
    await page.screenshot({ path: path.join(output, `feedback-${width}.png`) });
    await page.keyboard.press('Escape'); await details.waitFor({ state: 'detached' });
    assert.deepEqual(await bounds(), before, 'dismissing feedback must not move facts');
    assert.equal(await indicator.evaluate(el => el === document.activeElement), true);
    await indicator.click(); await verify.click(); await indicator.waitFor({ state: 'hidden' });
    assert.deepEqual(await bounds(), before, 'verification must not move facts');
    assert.equal(await drawer.evaluate(el => el.contains(document.activeElement)), true);
    await drawer.locator('[data-floe-dialog-header] button').click(); await drawer.waitFor({ state: 'detached' });
    console.log(`${width}px: ${before.length} unchanged detail bounds; keyboard disclosure, dismissal and explicit verification passed`);
  }
});
