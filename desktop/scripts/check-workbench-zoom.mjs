import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { measureZoom, prepareWorkbenchFrameFixture } from '../../internal/envapp/ui_src/scripts/fixtures/workbenchZoom.mjs';
import { bounded, createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';

const output = process.env.FLOEGENCE_TEST_REPORTS;
const desktop = path.resolve(import.meta.dirname, '..');
const session = await createDesktopTestSession(import.meta.url, { reportFile: path.join(output, 'zoom-lifecycle.json') });
await session.run(async () => {
  execFileSync(path.resolve(desktop, '../scripts/check_desktop_electron_test_runtime.sh'), [], { stdio: 'inherit' });
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: desktop, encoding: 'utf8' }).trim();
  assert(manifest.commit && commit.startsWith(manifest.commit));
  const floe = JSON.parse(await readFile(path.join(desktop, 'node_modules/@floegence/floe-webapp-core/package.json'))).version;
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'zoom-')));
  const home = path.join(directory, 'home');
  const state = path.join(directory, 'state');
  await mkdir(home);
  await mkdir(path.join(state, 'local-environment'), { recursive: true });
  let root = state;
  if (process.env.FLOEGENCE_TEST_PROJECT_ROOT) {
    // Keep the control socket below Darwin's path limit. The session owns both paths.
    root = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, '.' + randomBytes(3).toString('hex'));
    await symlink(state, root);
    await session.directory(root);
  }
  await session.target(path.join(bundle, 'redeven'), root);
  await writeFile(path.join(root, 'local-environment/config.json'), JSON.stringify({
    runtime_config_version: 1, agent_home_dir: home, shell: '/bin/bash',
    permission_policy: { schema_version: 1, local_max: { read: true, write: true, execute: true } },
  }));
  const profile = path.join(directory, 'profile');
  const app = await session.launchElectron(_electron, {
    executablePath: electron, chromiumSandbox: true, cwd: directory, args: [desktop, '--user-data-dir=' + profile],
    env: {
      ...process.env, HOME: home, ELECTRON_RUN_AS_NODE: undefined, REDEVEN_STATE_ROOT: root,
      REDEVEN_DESKTOP_USER_DATA_ROOT: profile, REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'),
      REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'), REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1',
      REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0', REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0',
      REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version, REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit,
    },
  });
  const report = { commit, floe, samples: [], errors: [] };
  const evidence = path.join(output, 'desktop-zoom.json');
  let page = await app.firstWindow();
  const shot = name => page.screenshot({ path: path.join(output, name + '.png'), timeout: 5000 });
  try {
    report.native = await app.evaluate(({ app }) => ({
      name: app.getName(), electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform,
      sandboxDisabled: app.commandLine.hasSwitch('no-sandbox'),
    }));
    assert.equal(report.native.sandboxDisabled, false);
    await page.waitForFunction(() => Boolean(window.redevenDesktopLanguage));
    await page.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
    await page.getByRole('button', { name: /^(Open|Show) window$/ }).first().click({ timeout: 45000 });
    page = await bounded(async () => {
      for (;;) {
        const env = app.context().pages().find(p => p.url().includes('/_redeven_proxy/env/'));
        if (env) return env;
        await delay(50);
      }
    }, 25000, 'Environment window');
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => report.errors.push(error.message));
    const win = await app.browserWindow(page);
    report.window = await win.evaluate(w => {
      w.show();
      w.focus();
      return { bounds: w.getBounds(), visible: w.isVisible() };
    });
    assert(report.window.visible);
    const tab = name => page.getByRole('tab', { name, exact: true }).filter({ visible: true }).first();
    const rail = key => page.locator('nav button[data-floe-bar-key="' + key + '"]:visible').first();
    // Let Desktop persist the preference through its own storage bridge, then
    // drop the retained welcome canvas before installing preview state.
    await tab('Activity').click();
    await rail('ai').waitFor();
    await page.reload();
    await rail('ai').waitFor();
    assert.equal(await page.locator('.workbench-widget').count(), 0, 'expected a cold Activity start');
    const { previewRows, threadId } = await prepareWorkbenchFrameFixture(page, home);
    await rail('ai').click();
    await page.locator('[data-thread-id="' + threadId + '"]:visible button').first().click();
    const composer = page.locator('[data-flower-selected-thread-id="' + threadId + '"] .flower-composer textarea:visible').first();
    const draft = 'Retain this draft during zoom';
    await composer.fill(draft);
    await rail('terminal').click();
    await page.locator('[data-terminal-panel-variant="panel"]:visible [data-testid="terminal-empty-create"]').first().waitFor();
    const input = await page.context().newCDPSession(page);
    const file = page.locator('[data-floe-keep-alive-view="workbench"] [data-file-browser-item-id]:visible').filter({ hasText: 'project-000' }).first();
    const widgets = page.locator('.workbench-widget');
    const enter = async () => {
      await tab('Workbench').click();
      await file.waitFor();
    };
    await enter();
    await measureZoom(page, input, report, 'first', 'wheel');
    const zoom = page.locator('.workbench-hud__scale');
    for (let i = 0; i < 16 && (await zoom.innerText()) !== '40%'; i++) {
      await page.getByRole('button', { name: 'Zoom out', exact: true }).first().click();
    }
    assert.equal(await zoom.innerText(), '40%');
    assert.equal(await widgets.count(), 19);
    await page.waitForFunction(rows => document.querySelectorAll('.workbench-widget table td strong').length >= 4 * rows, previewRows);
    report.rows = await widgets.filter({ has: page.locator('table td strong') }).evaluateAll(elements =>
      elements.map(el => el.querySelectorAll('table td strong').length));
    assert.deepEqual(report.rows, Array(4).fill(previewRows));
    await page.waitForFunction(() => document.querySelectorAll('[data-file-browser-item-id]').length >= 9 * 75);
    report.viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, nodes: document.querySelectorAll('*').length }));
    for (const source of ['wheel', 'button']) {
      await tab('Activity').click();
      await rail('terminal').waitFor();
      await enter();
      await measureZoom(page, input, report, 'repeat', source);
    }
    report.frames = await widgets.evaluateAll(elements => elements
      .filter(el => el.querySelector('[data-file-browser-item-id]'))
      .filter(el => {
        const box = el.getBoundingClientRect();
        return box.left < innerWidth && box.right > 0 && box.top < innerHeight && box.bottom > 0;
      })
      .map(el => ({ width: el.offsetWidth, rendered: el.getBoundingClientRect().width,
        documentWidth: el.querySelector('.workbench-widget__surface').offsetWidth })));
    assert(report.frames.length && report.frames.every(f => f.width === 356 && Math.abs(f.rendered - f.width) <= 1 && f.documentWidth === 890));
    await shot('files-settled');
    const preview = widgets.filter({ has: page.locator('table td strong') }).last();
    await preview.getByRole('button', { name: 'Zoom widget to fit viewport', exact: true }).first().evaluate(button => button.click());
    const cell = preview.locator('table td strong').first();
    await page.waitForFunction(element => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }, await cell.elementHandle());
    await delay(550);
    await shot('preview-settled');
    await cell.click();
    await page.locator('.workbench-widget.is-selected').filter({ has: page.locator('table td strong') }).waitFor();
    await cell.dblclick();
    report.selection = await page.evaluate(() => getSelection().toString().trim());
    assert.equal(report.selection, 'Application');
    const box = await cell.boundingBox();
    const before = await zoom.innerText();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 90);
    await page.waitForFunction(({ el, y }) => el.getBoundingClientRect().top < y - 10, { el: await cell.elementHandle(), y: box.y });
    await delay(300);
    assert.equal(await zoom.innerText(), before, 'scrolling selected text zoomed the canvas');
    report.previewScale = before;
    await tab('Activity').click();
    await rail('ai').click();
    await composer.waitFor();
    report.draftRetained = await composer.inputValue() === draft;
    assert(report.draftRetained);
    assert.deepEqual(report.errors, []);
    assert(report.samples.length === 6 && report.samples.every(s => s.passed), 'Desktop zoom budget exceeded');
  } catch (error) {
    report.error = String(error);
    report.previews = await page.locator('[data-workbench-widget-type="redeven.preview"]').evaluateAll(elements =>
      elements.map(el => ({ rows: el.querySelectorAll('table td strong').length, text: el.textContent.slice(0, 160) }))).catch(() => []);
    await shot('zoom-failure').catch(() => {});
    throw error;
  } finally {
    await writeFile(evidence, JSON.stringify(report, null, 2));
    await session.evidence(evidence);
  }
});
