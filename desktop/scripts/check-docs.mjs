import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createDesktopTestSession, bounded } from '../../scripts/desktop_test_session.mjs';

const output = process.env.FLOEGENCE_TEST_REPORTS;
const session = await createDesktopTestSession(import.meta.url, { reportFile: path.join(output, 'lifecycle.json') });
await session.run(async () => {
  const desktop = path.resolve(import.meta.dirname, '..');
  const bundle = process.env.REDEVEN_DESKTOP_BUNDLED_RUNTIME_ROOT;
  const manifest = JSON.parse(await readFile(path.join(bundle, 'desktop-bundle-manifest.json'), 'utf8'));
  const binary = path.join(bundle, 'redeven');
  const directory = await session.directory(await mkdtemp(path.join(tmpdir(), 'rd-docs-')));
  const state = path.join(directory, 'state');
  const root = path.join(process.env.FLOEGENCE_TEST_PROJECT_ROOT, 'e' + path.basename(directory).split('-').at(-1));
  await mkdir(state);
  // The supervisor releases services in registration order. Stop the target
  // while its short socket path is still reachable.
  await session.target(binary, root);
  await symlink(state, root);
  // A supervisor retry can release this exact alias even if the worker has exited.
  await session.command('Short Runtime state alias', process.execPath, [
    '-e',
    "const fs=require('node:fs');const [alias,state]=process.argv.slice(1);" +
      "try{require('node:assert/strict').equal(fs.readlinkSync(alias),state);fs.unlinkSync(alias)}catch(e){if(e.code!=='ENOENT')throw e}",
    root,
    state,
  ]);
  const home = path.join(directory, 'home');
  await mkdir(home);
  await mkdir(path.join(root, 'local-environment'), { recursive: true });
  await writeFile(
    path.join(root, 'local-environment/config.json'),
    JSON.stringify({
      runtime_config_version: 1,
      agent_home_dir: home,
      shell: '/bin/bash',
      permission_policy: { schema_version: 1, local_max: { read: true, write: true, execute: true } },
    }),
  );
  const env = {
    ...process.env,
    HOME: home,
    ELECTRON_RUN_AS_NODE: undefined,
    REDEVEN_STATE_ROOT: root,
    REDEVEN_DESKTOP_USER_DATA_ROOT: path.join(directory, 'profile'),
    REDEVEN_DESKTOP_CACHE_ROOT: path.join(directory, 'cache'),
    REDEVEN_DESKTOP_TEMP_ROOT: path.join(directory, 'temp'),
    REDEVEN_DESKTOP_AUTO_START_RUNTIME: '1',
    REDEVEN_DESKTOP_OPEN_DEVTOOLS: '0',
    REDEVEN_DESKTOP_LOCAL_UI_BIND: '127.0.0.1:0',
    REDEVEN_DESKTOP_BUNDLE_VERSION: manifest.version,
    REDEVEN_DESKTOP_BUNDLE_COMMIT: manifest.commit,
  };
  const report = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: desktop, encoding: 'utf8' }).trim(),
    checks: [],
    clients: [],
  };
  assert(report.commit.startsWith(manifest.commit));
  const app = await session.launchElectron(_electron, {
    executablePath: electron,
    cwd: directory,
    args: [desktop, '--user-data-dir=' + env.REDEVEN_DESKTOP_USER_DATA_ROOT],
    env,
  });
  report.clients.push(app.process().pid);
  const welcome = await app.firstWindow();
  welcome.setDefaultTimeout(30000);
  await welcome.waitForFunction(() => Boolean(window.redevenDesktopLanguage));
  await welcome.evaluate(() => window.redevenDesktopLanguage.setPreference('en-US'));
  await welcome.waitForFunction(
    async () =>
      (
        await window.redevenDesktopSettings.requestRuntimeFlower({
          method: 'GET',
          path: '/_redeven_proxy/api/ai/readiness',
        })
      ).ok,
    undefined,
    { timeout: 60000 },
  );
  await welcome
    .getByRole('button', { name: /^(Open|Show) window$/ })
    .first()
    .click({ timeout: 30000 });
  const page = await bounded(
    async () => {
      while (true) {
        const win = app
          .context()
          .pages()
          .find((p) => p.url().includes('/_redeven_proxy/env/'));
        if (win) return win;
        await delay(50);
      }
    },
    30000,
    'Environment window',
  );
  page.setDefaultTimeout(20000);
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const createResource = async (name) => {
    await button(page.locator('.docs-page > aside'), 'Create').click();
    await button(page.locator('.docs-command-panel'), name).click();
    await page.locator('.docs-name input:placeholder-shown').waitFor();
  };
  async function openDocs() {
    await page.getByRole('tab', { name: 'Activity', exact: true }).click();
    await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Docs').click();
  }
  await openDocs();
  const creation = page.waitForResponse(
    (response) => response.request().method() === 'PUT' && response.url().includes('/api/docs/'),
  );
  await createResource('New document');
  const documentID = (await (await creation).json()).data.id;
  await page.locator('.docs-title').fill('Desktop notes');
  const body = page.locator('.docs-body .ProseMirror');
  await body.click();
  await page.keyboard.insertText('From Desktop');
  await body.filter({ hasText: 'From Desktop' }).waitFor();
  await page
    .locator('.docs-status')
    .filter({ hasText: /^Saved$/ })
    .waitFor();
  await page.screenshot({ path: path.join(output, 'desktop-saved.png') });
  await page.reload();
  await openDocs();
  await body.filter({ hasText: 'From Desktop' }).waitFor();
  assert.equal(await page.locator('.docs-title').inputValue(), 'Desktop notes');
  await page.screenshot({ path: path.join(output, 'desktop-docs.png') });
  report.checks.push('Desktop create, edit, save and reopen');
  await body.focus();
  await body.locator('p').evaluate((p) => {
    const text = p.firstChild;
    globalThis.getSelection().setBaseAndExtent(text, 5, text, 12);
  });
  await button(page.locator('.docs-selection'), 'Polish').click();
  const side = page.locator('.docs-redi');
  await side.locator('header .redeven-redi-icon').waitFor();
  await side.locator('.docs-passage').waitFor();
  assert.equal((await side.locator('.docs-passage').innerText()).trim(), 'Desktop');
  assert.match(await side.locator('textarea').inputValue(), /Polish/);
  await page.screenshot({ path: path.join(output, 'desktop-side.png') });
  await side.locator('textarea').press('Escape');
  await side.waitFor({ state: 'hidden' });
  assert.equal((await body.innerText()).trim(), 'From Desktop');
  report.checks.push('Desktop selection toolbar and scoped Redi composer leave the text untouched');
  await body.focus();
  await body.locator('p').evaluate((p) => {
    globalThis.getSelection().setBaseAndExtent(p.firstChild, 5, p.firstChild, 12);
  });
  await button(page.locator('.docs-selection'), 'Add comment').click();
  const discussion = page.locator('.docs-discussions');
  await discussion.getByRole('textbox').fill('Review the platform name');
  await button(discussion, 'Add comment').click();
  await discussion.locator('.docs-comment').filter({ hasText: 'Review the platform name' }).waitFor();
  await page.locator('.docs-comment-pin').click();
  assert.equal(await discussion.locator('.docs-anchor').innerText(), 'Desktop');
  await page.screenshot({ path: path.join(output, 'desktop-discussion.png') });
  await button(discussion, 'Resolve').click();
  await page.locator('.docs-comment-pin').waitFor({ state: 'detached' });
  await button(discussion, 'Close').click();
  report.checks.push('Desktop anchored discussion, reveal and resolution');
  await button(page, 'Suggestions and revisions').click();
  const review = page.getByRole('dialog');
  await button(review, 'Suggest changes').click();
  await page.locator('.docs-title').fill('Suggested Desktop notes');
  await button(page.locator('.docs-suggest-mode'), 'Compare').click();
  await button(review, 'Submit suggestion').click();
  await review.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.docs-title').inputValue(), 'Desktop notes');
  await button(page, 'Suggestions and revisions').click();
  await review.getByRole('button', { name: /Pending review/ }).click();
  await button(review, 'Withdraw').click();
  await review.waitFor({ state: 'hidden' });
  await button(page.locator('.docs-page > aside'), 'Notifications').click();
  await review.getByText('No notifications here').waitFor();
  await page.keyboard.press('Escape');
  await review.waitFor({ state: 'hidden' });
  report.checks.push('Desktop suggestion submission, withdrawal and notifications');
  const library = page.locator('.docs-page aside');
  await button(library, 'Organize document · Desktop notes').click();
  await button(page.getByRole('dialog'), 'Add to favorites').click();
  await button(library, 'Favorites').click();
  await library.locator('.docs-row').filter({ hasText: 'Desktop notes' }).waitFor();
  await button(library, 'All documents').click();
  await button(page, 'Outline').click();
  await page.locator('.docs-outline').waitFor();
  await button(page, 'Outline').click();
  await page.locator('.docs-outline').waitFor({ state: 'hidden' });
  await body.locator('p').hover();
  await button(page, 'Block actions').click();
  await button(page.locator('.docs-block-menu'), 'Insert below').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.docs-block-menu').waitFor({ state: 'hidden' });
  report.checks.push('Desktop favorites and outline');
  const search = library.locator('.docs-search input');
  await search.fill('from desktop');
  await library.locator('.docs-snippet mark').filter({ hasText: 'From Desktop' }).waitFor();
  await search.fill('');
  await createResource('New document');
  await page.locator('.docs-title').fill('Desktop references');
  await body.click();
  await page.keyboard.press('@');
  const picker = page.getByRole('dialog').locator('.docs-picker input');
  await picker.fill('Desktop notes');
  await picker.press('Enter');
  const link = body.locator('.docs-internal-link');
  await link.filter({ hasText: 'Desktop notes' }).waitFor();
  await page.locator('.docs-status').filter({ hasText: /^Saved$/ }).waitFor();
  await link.click();
  await body.filter({ hasText: 'From Desktop' }).waitFor();
  await button(page.locator('.docs-page main > header'), 'File actions').click();
  await button(page.locator('.docs-command-panel'), 'Document links').click();
  const connections = page.getByRole('dialog');
  await connections.getByRole('button', { name: /Desktop references/ }).waitFor();
  await page.screenshot({ path: path.join(output, 'desktop-backlinks.png'), animations: 'disabled' });
  await button(connections, 'Close').click();
  report.checks.push('Desktop body search, reference insertion, navigation and backlinks');
  await button(page.locator('nav[data-floe-shell-slot="activity-bar"]'), 'Redi').click();
  await page.locator('.flower-composer textarea:visible').waitFor();
  const local = await welcome.evaluate(async () =>
    (await window.redevenDesktopLauncher.getSnapshot()).environments.find(
      (entry) => entry.kind === 'local_environment',
    ),
  );
  assert.ok(local?.runtime_started_at_unix_ms);
  const openFromChat = (startedAt) =>
    welcome.evaluate((request) => window.redevenDesktopLauncher.performAction(request), {
      kind: 'open_local_environment',
      environment_id: local.id,
      route: 'local_host',
      document: { target: { id: documentID }, startedAt },
    });
  assert.equal((await openFromChat(local.runtime_started_at_unix_ms + 1)).ok, false);
  assert.equal((await openFromChat(local.runtime_started_at_unix_ms)).ok, true);
  await body.filter({ hasText: 'From Desktop' }).waitFor();
  assert.equal(await page.locator('.docs-title').inputValue(), 'Desktop notes');
  report.checks.push('Launcher opens the exact document and rejects an obsolete Runtime');
  await createResource('New spreadsheet');
  await page.locator('.docs-book-title').fill('Desktop workbook');
  const formula = page.locator('.sheets-formula');
  for (const [ref, value] of [['A1', '21'], ['B1', '=A1*2']]) {
    await page.locator('[data-cell="' + ref + '"]').click();
    await formula.fill(value);
    await formula.press('Enter');
  }
  const total = page.locator('[data-cell="B1"]').filter({ hasText: /^42$/ });
  await total.waitFor();
  await page.locator('.docs-status').filter({ hasText: /^Saved$/ }).waitFor();
  await page.locator('.docs-row').filter({ hasText: 'Desktop notes' }).click();
  await body.filter({ hasText: 'From Desktop' }).waitFor();
  await library.locator('.docs-type').click();
  await button(page.locator('.docs-command-panel'), 'Sheets').click();
  await page.locator('.docs-row').filter({ hasText: 'Desktop workbook' }).click();
  await total.click();
  assert.equal(await formula.inputValue(), '=A1*2');
  await page.screenshot({ path: path.join(output, 'desktop-sheets.png'), animations: 'disabled' });
  report.checks.push('Desktop workbook creation, formula evaluation, autosave and reopen from Sheets');
  const tools = page.locator('.sheets-tools');
  await button(page.locator('.docs-page main > header'), 'Edit with Redi').click();
  const sheetChat = page.locator('.sheets-redi');
  await sheetChat.locator('.sheets-context').filter({ hasText: 'B1' }).waitFor();
  await sheetChat.locator('textarea').waitFor();
  await button(sheetChat, 'Close').click();
  if (await button(tools, 'Rows, columns and sheets').isVisible()) {
    await button(tools, 'Rows, columns and sheets').click();
  } else {
    await button(tools, 'More tools').click();
    await button(page.locator('.docs-command-panel'), 'Rows, columns and sheets').click();
  }
  await button(page.getByRole('dialog'), 'Insert rows above').click();
  await page.locator('[data-cell="B2"]').filter({ hasText: /^42$/ }).waitFor();
  await button(tools, 'Undo').click();
  await total.waitFor();
  await button(tools, 'Import and export').click();
  await button(tools, 'Import Excel workbook').click();
  await page.getByRole('dialog').locator('input[type=file]').waitFor({ state: 'attached' });
  await page.keyboard.press('Escape');
  await button(tools, 'Import and export').click();
  await button(tools, 'Download Excel workbook').waitFor();
  report.checks.push('Desktop selection context, structural adjustment, undo and XLSX controls');
  await session.closeElectron(app);
  await session.writeEvidence(path.join(output, 'desktop-docs.json'), report);
});
