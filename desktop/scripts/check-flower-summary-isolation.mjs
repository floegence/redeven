import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import electron from 'electron';
import { _electron } from '../../internal/envapp/ui_src/node_modules/playwright/index.mjs';
import { createDesktopTestSession } from '../../scripts/desktop_test_session.mjs';
import { createBuiltFlowerPreview } from './flower-preview.mjs';

const session = await createDesktopTestSession(import.meta.url, { timeoutMs: 180000 });
await session.run(async () => {
  const state = await session.directory(await mkdtemp(path.join(tmpdir(), 'flower-summary-isolation-')));
  const output = process.env.FLOEGENCE_TEST_REPORTS ?? path.resolve(import.meta.dirname, '../dist/summary-isolation');
  await mkdir(output, { recursive: true });
  const preview = await createBuiltFlowerPreview(session, state);
  const snapshot = preview.mixedEnvironmentFixture().snapshot;
  snapshot.environments = snapshot.environments.map(entry => ({ ...entry, runtime_service: {
    ...(entry.runtime_service ?? entry.local_environment_runtime_service), compatibility: 'compatible',
    compatibility_epoch: preview.RUNTIME_SERVICE_COMPATIBILITY_EPOCH, protocol_version: preview.RUNTIME_SERVICE_PROTOCOL_VERSION,
    open_readiness: { state: 'openable' }, ai_readiness: { state: 'inspecting' },
  } }));
  const entry = path.join(state, 'main.cjs');
  await writeFile(entry, `const { app, BrowserWindow } = require('electron');
app.enableSandbox(); app.whenReady().then(() => new BrowserWindow({width:1280,height:900,webPreferences:{sandbox:true,contextIsolation:true}}).loadURL('about:blank'));`);
  const application = await session.launchElectron(_electron, { executablePath: electron, chromiumSandbox: true, args: [entry, `--user-data-dir=${state}/profile`], cwd: state,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined } });
  const page = await application.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(snapshot => { window.navigationSnapshot = { ...snapshot, navigation_revision: 1 }; }, snapshot);
  await page.goto(new URL('flower-navigation.html?summary-isolation&settled-history', preview.url).href);
  await page.getByRole('button', { name: 'Flower', exact: true }).click();
  await page.evaluate(() => window.navigationFixture.releaseRuntime());
  const select = async id => {
    await page.locator(`[data-thread-id="${id}"] button`).first().click();
    await page.locator(`[data-flower-selected-thread-id="${id}"][data-flower-selected-thread-loading="false"]`).waitFor();
  };
  const composer = page.locator('.flower-composer-content textarea').first();
  await select('peer-thread');
  await composer.fill('Draft on the completed conversation');
  await page.evaluate(() => window.navigationFixture.invalidatePeerSummary());
  await page.locator('[data-flower-composer-control="read_only"]').first().waitFor();
  assert.equal(await composer.isEditable(), false);
  await select('navigation-thread');
  await composer.fill('One explicit submission');
  await page.locator('[data-flower-primary-action="send"]').click();
  await page.locator('[data-flower-message-id="sent-reply"]').waitFor({ state: 'attached' });
  const draft = 'Keep this draft through the reconnect';
  await composer.fill(draft);
  const counters = () => page.evaluate(() => ({ streams: window.navigationFixture.streams, turns: window.navigationFixture.turnRequests,
    observers: window.navigationFixture.historyRequests.map(request => request.observer_id).filter(Boolean),
    mutations: window.navigationFixture.requests.filter(route => /\/(turns|resume|retry|stop|approvals|input|queue)(\/|$)/u.test(route)),
  }));
  const before = await counters();
  assert.equal(before.streams, 1);
  assert.equal(before.turns.length, 1);
  assert.ok(before.turns[0].client_request_id);
  assert.equal(before.turns[0].input.text, 'One explicit submission');
  assert.equal(before.mutations.length, 1);
  await page.evaluate(() => window.navigationFixture.disconnectStream());
  await page.waitForFunction(() => window.navigationFixture.historyRequests.some(request => request.observer_id === 'observer-2'));
  await page.waitForFunction(() => document.querySelector('.flower-composer-content textarea')?.matches(':read-write') && !document.querySelector('[data-flower-sync-state]'));
  assert.equal(await composer.inputValue(), draft);
  await composer.press('End');
  await composer.pressSequentially(' and keep typing');
  await page.waitForTimeout(1500);
  assert.equal(await composer.inputValue(), `${draft} and keep typing`);
  const after = await counters();
  assert.equal(after.streams, 2);
  assert.deepEqual(after.turns, before.turns);
  assert.deepEqual(after.mutations, before.mutations);
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'reconnected.png') });
  await session.closeElectron(application);
  await session.writeEvidence(path.join(output, 'summary-isolation.json'), { status: 'passed', platform: process.platform, streams: after.streams,
    observers: [...new Set(after.observers)], explicitSubmissions: before.turns.length, additionalMutations: after.mutations.length - before.mutations.length,
    peerReadOnly: true, draftPreserved: true, editableAfterReconnect: true });
});
