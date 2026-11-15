import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { expect } from '../internal/envapp/ui_src/node_modules/playwright/test.mjs';
import {
  stopRuntime,
  openEnvPage,
} from '../internal/envapp/ui_src/scripts/checkSemanticTerminalCarrier.mjs';

// Explicit opt-in qualification. Credentials are read from the selected profile
// and written only into a new private state directory; source bytes never change.
const [binaryRoot, reportRoot, sourceProfile] = process.argv.slice(2);
if (![binaryRoot, reportRoot, sourceProfile].every((value) => value && path.isAbsolute(value))) {
  throw new Error(
    'Use <absolute product binary directory> <fresh absolute report directory> <absolute source profile>',
  );
}
const report = {
  scope: 'Actual Redeven binary, supported default HTTP loopback Local UI, Tessiven composer, real Flower model, immutable canvas versions and full process restart',
  passed: false,
  assertions: [],
};
const phase = async (value) => {
  report.phase = value;
  console.log(`[tessiven] ${value}`);
  await writeFile(path.join(reportRoot, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
};
const digest = (value) => createHash('sha256').update(value).digest('hex');
const executable = path.join(binaryRoot, 'redeven');
report.binarySHA256 = digest(await readFile(executable));
report.runtimeSHA256 = digest(await readFile(path.join(binaryRoot, 'redevplugin-runtime')));
const originals = new Map();
for (const file of ['config.json', 'secrets.json']) originals.set(file, await readFile(path.join(sourceProfile, file)));
const source = JSON.parse(originals.get('config.json'));
const providers = source.ai.providers.filter((provider) => provider.type === 'deepseek');
assert.equal(providers.length, 1, 'exact configured provider required');
const provider = {
  ...providers[0],
  model_selection: { selected_models: ['deepseek-flash'] },
};
delete provider.models;
const credential = JSON.parse(originals.get('secrets.json')).ai.provider_api_keys[provider.id];
assert.ok(credential, 'configured credential required');
await mkdir(reportRoot, { mode: 0o700 });
const home = path.join(reportRoot, 'home');
const stateRoot = path.join(reportRoot, 'state');
const environment = path.join(stateRoot, 'local-environment');
await mkdir(home, { mode: 0o700 });
await mkdir(environment, { recursive: true, mode: 0o700 });
await writeFile(
  path.join(environment, 'config.json'),
  JSON.stringify(
    {
      runtime_config_version: 1,
      agent_home_dir: home,
      shell: '/bin/sh',
      permission_policy: {
        schema_version: 1,
        local_max: { read: true, write: true, execute: true },
      },
      filesystem_scope: {
        schema_version: 1,
        default_root_id: 'home',
        roots: [
          {
            id: 'home',
            label: 'Home',
            kind: 'home',
            path: home,
            permissions: { read: true, write: true },
          },
        ],
      },
      ai: {
        providers: [provider],
        current_model_id: provider.id + '/deepseek-flash',
        permission_type: 'full_access',
        computer_use_enabled: false,
        auto_update_model_catalog: false,
      },
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
await writeFile(
  path.join(environment, 'secrets.json'),
  JSON.stringify({
    schema_version: 1,
    ai: { provider_api_keys: { [provider.id]: credential } },
  }),
  { mode: 0o600 },
);
const processEnvironment = { ...process.env, HOME: home, GOWORK: 'off' };
let runtime, browser, page;
const errors = [];
const startProduct = async () => {
  const startup = path.join(reportRoot, 'startup.json');
  await rm(startup, { force: true });
  const child = spawn(executable, [
    'run', '--mode', 'local', '--state-root', stateRoot, '--local-ui-bind', '127.0.0.1:0',
    '--local-ui-protocol', 'http', '--presentation', 'machine', '--startup-report-file', startup,
  ], { env: processEnvironment, stdio: ['ignore', 'pipe', 'pipe'] });
  const state = { exited: false, stdout: '', stderr: '' };
  runtime = { child, state };
  child.stdout.on('data', chunk => { state.stdout = (state.stdout + chunk).slice(-65536); });
  child.stderr.on('data', chunk => { state.stderr = (state.stderr + chunk).slice(-65536); });
  child.once('exit', () => { state.exited = true; });
  let ready;
  await expect.poll(async () => {
    assert.equal(state.exited, false, 'runtime exited before readiness');
    ready = await readFile(startup, 'utf8').then(JSON.parse).catch(() => null);
    return ready?.status;
  }, { timeout: 60000 }).toBe('ready');
  return ready;
};
const openProduct = async (ready, canvasID) => {
  browser = await chromium.launch({ headless: true, args: ['--use-mock-keychain', '--password-store=basic'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', colorScheme: 'light' });
  const url = new URL('_redeven_proxy/env/', ready.local_ui_url);
  url.searchParams.set('surface', 'tessiven');
  if (canvasID) url.searchParams.set('canvas', canvasID);
  ({ page } = await openEnvPage(context, url.href));
  page.on('pageerror', error => errors.push({ phase: report.phase, message: error.message, stack: error.stack }));
  page.on('framenavigated', frame => {
    const url = new URL(frame.url() || 'about:blank');
    (report.frameNavigations ??= []).push({ phase: report.phase, at: new Date().toISOString(), main: frame === page.mainFrame(), origin: url.origin, pathname: url.pathname });
  });
  page.on('response', async response => {
    const pathname = new URL(response.url()).pathname;
    if (response.status() >= 400 && pathname.includes('/tessiven/')) {
      const body = await response.text().catch(() => 'Response body unavailable');
      (report.failedRequests ??= []).push({ pathname, status: response.status(), body });
    }
  });
};
const api = async endpoint => {
  const response = await page.request.get(new URL(endpoint, page.url()).href);
  assert.equal(response.ok(), true, `GET ${endpoint}: ${response.status()}`);
  const body = await response.json();
  assert.equal(body.ok, true);
  return body.data;
};
const canvasPath = () => '/_redeven_proxy/api/tessiven/canvases/' + encodeURIComponent(report.canvasID);
const editor = () => page.locator('.tessiven-flower-composer textarea:visible');
const submit = async text => {
  await expect(editor()).toBeEnabled({ timeout: 30000 });
  await editor().fill('Use only the canvas tools for this task. Browser verification is owned by the external qualification harness; do not launch browsers through tools or access the OS keychain.\n\n' + text);
  const priorTurn = report.threadID ? (await api('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(report.threadID))).current.turn_id : '';
  await page.locator('.tessiven-flower-composer:visible').getByRole('button', { name: 'Send', exact: true }).click();
  const flower = page.locator('.tessiven-flower-canvas:visible [data-flower-selected-thread-id]');
  await expect(flower).toHaveAttribute('data-flower-selected-thread-id', /.+/, { timeout: 30000 });
  const threadID = await flower.getAttribute('data-flower-selected-thread-id');
  if (report.threadID) assert.equal(threadID, report.threadID);
  report.threadID = threadID;
  let detail;
  await expect.poll(async () => {
    detail = await api('/_redeven_proxy/api/ai/threads/' + encodeURIComponent(report.threadID));
    return detail.current.turn_id && detail.current.turn_id !== priorTurn && detail.current.activity === 'idle' && detail.current.last_outcome;
  }, { timeout: 480000, intervals: [500, 1000] }).toBe('completed');
  (report.turns ??= []).push({ detail });
  assert.equal(detail.current.failure ?? null, null);
  assert.ok(detail.thread.model_context?.used_at, 'canonical context use receipt');
  assert.match(JSON.stringify(detail.thread.model_context), /tessiven.design/);
  return detail;
};
try {
  const ready = await startProduct();
  await phase('Product runtime ready');
  await openProduct(ready);
  const surface = page.locator('section.tessiven');
  await expect(surface).toBeVisible();
  const before = await api('/_redeven_proxy/api/tessiven/canvases');
  const existing = new Set(before.canvases.map(canvas => canvas.id));
  for (let visit = 0; visit < 3; visit++) {
    await surface.getByRole('button', { name: 'New canvas', exact: true }).click();
    await expect(surface.getByRole('heading', { level: 1 })).toHaveText('Untitled canvas');
    assert.deepEqual((await api('/_redeven_proxy/api/tessiven/canvases')).canvases.map(canvas => canvas.id), before.canvases.map(canvas => canvas.id));
    await surface.getByRole('button', { name: 'Canvases', exact: true }).click();
  }
  await surface.getByRole('button', { name: 'New canvas', exact: true }).click();
  await editor().fill('Retain this local canvas draft.');
  await surface.getByRole('button', { name: 'Canvases', exact: true }).click();
  await surface.getByRole('button', { name: 'New canvas', exact: true }).click();
  await expect(editor()).toHaveValue('Retain this local canvas draft.');
  assert.equal((await api('/_redeven_proxy/api/tessiven/canvases')).canvases.length, before.canvases.length);
  report.assertions.push('Repeated New canvas visits and local drafts do not create persisted canvases');
  await page.screenshot({ path: path.join(reportRoot, 'unsaved-canvas.png') });
  await phase('Creating a canvas through the product composer');
  await submit(`Read redeven-tessiven and the current schema. Populate the current selected Tessiven canvas with title Qualification topology. Use exactly one descriptive node id host, name Qualification host, runtimeRef local:local; one logical service id api, name Qualification API, kind api; and one instance id api-1, nodeRef host, serviceRef api, role standalone. This is an illustrative user-provided topology, not an observed live service. Do not add resource bindings, claim runtime health, use terminal commands, delegate or manage runtimes. Read the current version, validate and save one new immutable version to this same canvas. Report the saved version.`);
  const created = (await api('/_redeven_proxy/api/tessiven/canvases')).canvases.filter(canvas => !existing.has(canvas.id));
  assert.equal(created.length, 1);
  report.canvasID = created[0].id;
  assert.equal(report.turns[0].detail.thread.tessiven_canvas_id, report.canvasID);
  const first = await api(canvasPath() + '/versions/latest');
  assert.equal(first.document.metadata.title, 'Qualification topology');
  assert.equal(first.document.nodes.length, 1);
  assert.equal(first.document.services.length, 1);
  assert.equal(first.document.instances.length, 1);
  assert.equal(first.document.instances[0].binding, undefined);
  await expect(surface.getByRole('heading', { level: 1 })).toHaveText('Qualification topology');
  await expect(surface.locator('[data-node-id="host"]')).toBeVisible();
  await expect(surface.locator('[data-service-id="api"]')).toBeVisible();
  await page.screenshot({ path: path.join(reportRoot, 'created-canvas.png') });
  report.firstVersion = first;
  report.assertions.push('The actual composer, real model, canonical context, saved version and rendered graph agree');
  await phase('Applying an exact second-turn edit');
  await submit(`Read the same canvas ${report.canvasID}. Change only its metadata title to Qualification topology revised using tessiven_edit_canvas. Preserve every other field and all IDs. Save one new version and verify it.`);
  const second = await api(canvasPath() + '/versions/latest');
  const expected = structuredClone(first.document);
  expected.metadata.title = 'Qualification topology revised';
  assert.deepEqual(second.document, expected);
  assert.equal(second.number, first.number + 1);
  assert.equal((await api(canvasPath() + '/versions/' + first.number)).digest, first.digest);
  await expect(surface.getByRole('heading', { level: 1 })).toHaveText(expected.metadata.title);
  await surface.locator('.tessiven-version-link').click();
  const versions = page.getByRole('dialog', { name: 'Versions', exact: true });
  await versions.locator('.tessiven-version-row').filter({ has: page.getByText('Version ' + first.number, { exact: true }) }).getByRole('button', { name: 'View', exact: true }).click();
  await expect(surface.getByRole('heading', { level: 1 })).toHaveText(first.document.metadata.title);
  await expect(surface).toContainText('You are viewing a saved version');
  await page.screenshot({ path: path.join(reportRoot, 'historical-canvas.png') });
  await surface.getByRole('button', { name: 'Open latest version', exact: true }).click();
  await expect(surface.getByRole('heading', { level: 1 })).toHaveText(expected.metadata.title);
  report.secondVersion = second;
  report.assertions.push('Second-turn exact editing preserves historical bytes and history navigation restores the selected version');
  await page.reload();
  // New canvases are selected in memory; reopen through their public deep link.
  const link = new URL('_redeven_proxy/env/', ready.local_ui_url);
  link.searchParams.set('surface', 'tessiven'); link.searchParams.set('canvas', report.canvasID);
  await page.goto(link.href);
  await expect(surface.getByRole('heading', { level: 1 })).toHaveText(expected.metadata.title);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: path.join(reportRoot, 'canvas-dark.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await surface.evaluate(element => element.scrollWidth > innerWidth), false, 'narrow canvas fits viewport');
  await page.screenshot({ path: path.join(reportRoot, 'canvas-mobile.png') });
  await browser.close(); browser = undefined;
  await stopRuntime(runtime);
  assert.equal(runtime.state.exited, true);
  await writeFile(path.join(reportRoot, 'runtime-before-restart.log'), runtime.state.stdout + runtime.state.stderr, { mode: 0o600 });
  const restarted = await startProduct();
  await openProduct(restarted, report.canvasID);
  await expect(page.locator('section.tessiven h1')).toHaveText(expected.metadata.title);
  assert.equal((await api(canvasPath())).flower_thread_id, report.threadID);
  await phase('Continuing the same conversation after full process restart');
  await submit(`Read this canvas ${report.canvasID} at the current version and at version ${first.number}. Report both titles, verify them with tools, do not modify anything, and finish with RESTORED.`);
  assert.equal((await api(canvasPath() + '/versions/latest')).digest, second.digest);
  await expect(page.locator('.tessiven-flower-conversation')).toContainText('RESTORED');
  await page.screenshot({ path: path.join(reportRoot, 'restarted-conversation.png') });
  report.assertions.push('Reload and full Runtime process restart retain the canvas, exact versions and same-thread real-model continuation');
  report.runtimeManagement = 'Covered separately by isolated owner/resource contract tests; this browser test performs no Runtime lifecycle mutation';
  assert.deepEqual(errors, []);
  report.passed = true;
} catch (error) {
  report.error = String(error);
  if (page) {
    report.visibleText = await page.locator('body').innerText().catch(() => '');
    await page.screenshot({ path: path.join(reportRoot, 'failure.png') }).catch(() => {});
  }
  throw error;
} finally {
  report.pageErrors = errors;
  const cleanupErrors = [];
  if (browser) await browser.close().catch(error => cleanupErrors.push(error));
  await stopRuntime(runtime).catch(error => cleanupErrors.push(error));
  await rm(path.join(environment, 'secrets.json'), { force: true }).then(() => { report.temporaryCredentialsRemoved = true; }, error => cleanupErrors.push(error));
  report.runtimeStopped = !runtime || runtime.state.exited;
  for (const [file, before] of originals) {
    try { assert.equal(digest(await readFile(path.join(sourceProfile, file))), digest(before), 'Source profile changed'); }
    catch (error) { cleanupErrors.push(error); }
  }
  if (cleanupErrors.length) { report.passed = false; report.cleanupErrors = cleanupErrors.map(String); }
  await writeFile(path.join(reportRoot, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  if (runtime) await writeFile(path.join(reportRoot, 'runtime.log'), runtime.state.stdout + runtime.state.stderr, { mode: 0o600 });
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'Product qualification cleanup failed');
}
