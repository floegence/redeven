import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../../internal/envapp/ui_src/node_modules/playwright/test.mjs';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';

const require = createRequire(import.meta.url);
const { mixedEnvironmentFixture } = require('../dist/testSupport/mixedEnvironmentFixture.js');
const { DESKTOP_LAUNCHER_GET_SNAPSHOT_CHANNEL, DESKTOP_LAUNCHER_SNAPSHOT_UPDATED_CHANNEL } = require('../dist/shared/desktopLauncherIPC.js');
const desktop = fileURLToPath(new URL('../', import.meta.url));
const output = process.env.FLOEGENCE_TEST_REPORTS ?? path.join(desktop, 'dist/cloud-drawer-acceptance');
const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 150000 });

await session.run(async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'redeven-cloud-drawer-'));
  await session.directory(directory);
  await mkdir(output, { recursive: true });
  const instance = randomUUID();
  const application = await session.launchElectron(_electron, {
    executablePath: electron,
    chromiumSandbox: true,
    args: [desktop, `--redeven-dev-instance=${instance}`],
    cwd: directory,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, REDEVEN_STATE_ROOT: directory,
      REDEVEN_DESKTOP_DEV_INSTANCE_ID: instance, REDEVEN_DESKTOP_AUTO_START_RUNTIME: '0',
      REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'user-data'), REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'),
      REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'), REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0' },
  });
  const page = await application.firstWindow();
  await page.waitForURL('**/welcome/**');
  await page.locator('[data-owner-id]').first().waitFor();
  await page.evaluate(() => window.redevenDesktopLanguage.setPreference('zh-CN'));
  const { snapshot } = mixedEnvironmentFixture({ linkState: 'linked' });
  const live = await page.evaluate(() => window.redevenDesktopLauncher.getSnapshot());
  snapshot.snapshot_generation = live.snapshot_generation;
  snapshot.snapshot_revision = (live.snapshot_revision ?? 0) + 1000;
  const runtime = snapshot.environments.find(entry => entry.kind === 'local_environment');
  const binding = runtime.runtime_service.bindings.cloud_link;
  binding.cloud = { association_revision: 1, enabled: true, approval_state: 'approved', connection_state: 'connected', route_revision: 0, route: { kind: 'direct' } };
  await application.evaluate(({ BrowserWindow, ipcMain }, { snapshot, updateChannel, readChannel }) => {
    const contents = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes('/welcome/')).webContents;
    ipcMain.removeHandler(readChannel);
    ipcMain.handle(readChannel, event => event.sender === contents ? snapshot : undefined);
    const send = contents.send.bind(contents);
    contents.send = (channel, ...args) => channel === updateChannel ? send(channel, snapshot) : send(channel, ...args);
    contents.send(updateChannel, snapshot);
  }, { snapshot, updateChannel: DESKTOP_LAUNCHER_SNAPSHOT_UPDATED_CHANNEL, readChannel: DESKTOP_LAUNCHER_GET_SNAPSHOT_CHANNEL });
  const card = page.locator(`[data-environment-group="${runtime.id}"]`);
  const tabs = card.getByRole('tab');
  const browserHandoffs = await application.evaluateHandle(({ shell }) => {
    const urls = [];
    shell.openExternal = async url => { urls.push(url); };
    return urls;
  });
  const approvalURL = `${binding.cloud_origin}/environments/env_0_0/access`;
  const report = [];
  page.setDefaultTimeout(12000);
  try {
  for (const [width, theme] of [[1440, 'light'], [720, 'dark']]) {
    await application.evaluate(({ BrowserWindow, nativeTheme }, { width, theme }) => {
      nativeTheme.themeSource = theme;
      BrowserWindow.getAllWindows().find(win => win.webContents.getURL().includes('/welcome/')).setContentSize(width, 900);
    }, { width, theme });
    let firstHeight;
    for (const tabIndex of [0, 1]) {
      const tab = tabs.nth(tabIndex);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      const panelID = await tab.getAttribute('aria-controls');
      const row = card.locator(`[role="tabpanel"][id="${panelID}"] [data-runtime-cloud-row]:visible`);
      await row.waitFor();
      assert.match(await row.innerText(), /已连接/u);
      assert.equal(await card.getByRole('button', { name: '更换通路' }).count(), 0);
      const bounds = await card.boundingBox();
      firstHeight ??= bounds.height;
      assert.ok(Math.abs(bounds.height - firstHeight) < 1);
      await row.click();
      const drawer = page.getByRole('dialog', { name: 'Redeven Cloud', exact: true });
      await drawer.waitFor();
      assert.equal(await drawer.getAttribute('data-floe-drawer-side'), 'right');
      assert.ok(await drawer.getByText('已批准', { exact: true }).isVisible());
      assert.ok(await drawer.getByText('直连', { exact: true }).isVisible());
      const help = drawer.getByRole('button', { name: '什么是通路？' });
      if (tabIndex === 0) await help.hover();
      else await help.focus();
      const tooltip = page.locator('[role="tooltip"]').filter({ hasText: '直接连接，也可以通过网关连接' });
      await expect(tooltip).toBeVisible();
      assert.ok(await tooltip.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= window.innerWidth && element.scrollWidth <= element.clientWidth + 1;
      }));
      await drawer.getByRole('button', { name: '管理批准' }).click();
      await expect.poll(() => browserHandoffs.evaluate(urls => urls.slice())).toEqual(Array(report.length + 1).fill(approvalURL));
      if (tabIndex === 0) {
        await drawer.evaluate(async element => {
          await document.fonts.ready;
          await Promise.all(element.getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
        });
        await drawer.screenshot({ path: path.join(output, `cloud-drawer-${theme}.png`) });
      }
      await drawer.getByRole('button', { name: '断开云端' }).click();
      await page.getByRole('button', { name: '取消', exact: true }).click();
      await drawer.getByRole('button', { name: '关闭', exact: true }).click();
      await drawer.waitFor({ state: 'hidden' });
      assert.equal(await tabs.nth(tabIndex).getAttribute('aria-selected'), 'true');
      assert.ok(Math.abs((await card.boundingBox()).height - bounds.height) < 1);
      report.push({ width, theme, tab: await tabs.nth(tabIndex).innerText(), height: bounds.height, approvalURL });
    }
    await tabs.first().click();
    await card.screenshot({ path: path.join(output, `cloud-card-${theme}.png`) });
    await card.locator('button[aria-haspopup="menu"]:visible').first().click();
    await page.getByRole('menu').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'hidden' });
  }
  } catch (error) {
    await page.screenshot({ path: path.join(output, 'cloud-drawer-failure.png') });
    await writeFile(path.join(output, 'cloud-drawer-failure.txt'), `${error}\n${await page.locator('body').ariaSnapshot()}`);
    throw error;
  }
  await writeFile(path.join(output, 'cloud-drawer.json'), JSON.stringify({ cases: report, source: 'production Welcome with a fixture Runtime snapshot' }, null, 2));
});
