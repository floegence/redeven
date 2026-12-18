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
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await session.defer('Capture the interrupted Redi check', async () => {
    if (page.isClosed()) return;
    await page.screenshot({ path: path.join(output, 'failure.png') });
    const state = await page.evaluate(() => ({ requests: window.navigationFixture?.requests, streams: window.navigationFixture?.streams,
      sideReads: window.navigationFixture?.sideReads, readings: window.navigationFixture?.historyRequests, controls: Array.from(document.querySelectorAll('[data-flower-composer-control]'), control => control.className) }));
    await writeFile(path.join(output, 'failure.json'), JSON.stringify({ state, errors }, null, 2));
  }, { phase: 'release' });
  await page.addInitScript(snapshot => { window.navigationSnapshot = { ...snapshot, navigation_revision: 1 }; }, snapshot);
  await page.goto(new URL('flower-navigation.html?summary-isolation&settled-history', preview.url).href);
  await page.getByRole('button', { name: 'Redi', exact: true }).click();
  await page.evaluate(() => window.navigationFixture.releaseRuntime());
  const select = async id => {
    await page.locator(`[data-thread-id="${id}"] button`).first().click();
    await page.locator(`[data-flower-selected-thread-id="${id}"][data-flower-selected-thread-loading="false"]`).waitFor();
  };
  const composer = page.locator('.flower-composer-content textarea').first();
  await select('peer-thread');
  await page.getByText('The peer has completed.', { exact: true }).filter({ visible: true }).waitFor();
  await composer.fill('Draft on the completed conversation');
  await page.evaluate(() => window.navigationFixture.invalidatePeerSummary());
  await page.locator('[data-flower-composer-control="read_only"]').filter({ visible: true }).waitFor();
  assert.equal(await composer.isEditable(), false);
  await select('navigation-thread');
  await page.locator('.flower-chat-transcript:not([data-flower-tail-preparing]) [data-flower-reading-item="density-reading"]').waitFor();
  await composer.fill('One explicit submission');
  await page.locator('[data-flower-primary-action="send"]').click();
  const waitForReply = text => page.locator('[data-flower-message-id="sent-reply"]').filter({ hasText: text, visible: true }).waitFor();
  await waitForReply('Command received.');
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
  await page.evaluate(() => {
    window.syncInterruptions = [];
    const selector = '.flower-thread-sync-error, [data-flower-sync-state="reconnecting"], [data-flower-sync-state="failed"], [data-restored="true"]';
    const watch = new MutationObserver(records => {
      for (const record of records) {
        for (const node of [record.target, ...record.addedNodes]) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) window.syncInterruptions.push(node.className);
        }
      }
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-flower-sync-state', 'data-restored'] });
    window.stopWatchingSync = () => watch.disconnect();
    window.navigationFixture.invalidateReading();
  });
  await page.waitForFunction(count => window.navigationFixture.historyRequests.filter(request => request.observer_id).length >= count + 3, before.observers.length);
  await page.evaluate(() => window.navigationFixture.publishRecoveredReply());
  await waitForReply('Live after local recovery.');
  const newSide = page.locator('.flower-status-side-actions .flower-header-icon-button').filter({ visible: true });
  if (!await newSide.count()) await page.locator('.flower-thread-status-toggle').filter({ visible: true }).click();
  await newSide.click();
  const sideComposer = page.locator('.flower-side-compose textarea');
  await sideComposer.fill('Independent child question');
  await page.locator('.flower-side-compose-actions button').last().click();
  const sidePanel = page.locator('.flower-side-conversation');
  await sidePanel.getByText('Side reply in progress.', { exact: true }).waitFor();
  await sideComposer.fill('Keep the child draft');
  await page.evaluate(() => {
    const fixture = window.navigationFixture;
    fixture.refreshFacts();
    fixture.invalidateSide();
    fixture.publishRecoveredReply();
  });
  await waitForReply('Live after local recovery. Live after local recovery.');
  await page.waitForFunction(() => window.navigationFixture.sideReads.length >= 4);
  const liveExtents = [512, 4096, 16384, 65536];
  for (const extent of liveExtents) {
    await page.evaluate(target => {
      window.navigationFixture.growSide(target);
      window.navigationFixture.publishRecoveredReply();
    }, extent);
    const marker = sidePanel.getByText('Live ' + extent, { exact: true });
    await marker.waitFor({state: 'visible'});
    await page.waitForFunction(target => {
      const viewport = document.querySelector('.flower-side-transcript');
      const cell = [...viewport.querySelectorAll('td')].find(value => value.textContent.trim() === 'Live ' + target);
      if (!cell) return false;
      const rect = cell.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
      return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
    }, extent);
    assert.equal(await sideComposer.inputValue(), 'Keep the child draft');
    assert.equal(await composer.inputValue(), draft);
  }
  await waitForReply('Live after local recovery. '.repeat(6).trim());
  const sideBodies = await page.evaluate(() => window.navigationFixture.sideBodies);
  assert.equal(sideBodies[0].offset_bytes, 512);
  assert.deepEqual(sideBodies[0], sideBodies[1]);
  assert.ok(sideBodies.at(-1).through_bytes > 65536);
  assert.equal(await sidePanel.getByText('Final side response.', { exact: true }).count(), 0);
  await page.screenshot({ path: path.join(output, 'live-child.png') });
  await page.evaluate(() => window.navigationFixture.completeSide());
  await sidePanel.getByText('Final side response.', { exact: true }).waitFor();
  assert.equal(await sidePanel.getByText('Live 65536', { exact: true }).count(), 1);
  await page.evaluate(() => { for (let index = 0; index < 6; index++) window.navigationFixture.refreshFacts(); });
  await sideComposer.press('End');
  await sideComposer.pressSequentially(' too');
  await page.waitForTimeout(1200);
  assert.equal(await sideComposer.inputValue(), 'Keep the child draft too');
  await sidePanel.getByText('Final side response.', { exact: true }).waitFor();
  const side = await page.evaluate(() => ({ streams: window.navigationFixture.sideStreams, reads: window.navigationFixture.sideReads,
    starts: window.navigationFixture.sideStarts, cancellations: window.navigationFixture.cancellations }));
  assert.equal(side.streams, 1);
  assert.equal(side.starts.length, 1);
  assert.ok(side.starts[0]);
  assert.equal(side.cancellations, 0);
  assert.deepEqual(side.reads.map(read => [read.observer_id, read.reading_revision]), [1, 2, 3, 4, 5].map(revision => ['side-1', revision]));
  assert.deepEqual(await page.evaluate(() => { window.stopWatchingSync(); return window.syncInterruptions; }), []);
  await page.screenshot({ path: path.join(output, 'parent-child.png') });
  await page.locator('.flower-side-close').click();
  assert.equal(await composer.inputValue(), draft);
  assert.equal(await composer.isEditable(), true);
  assert.equal(await page.locator('.flower-thread-sync-error, [data-flower-sync-state="reconnecting"]').count(), 0);
  const repaired = await counters();
  assert.equal(repaired.streams, 1);
  assert.deepEqual(repaired.observers.slice(before.observers.length), ['observer-1', 'observer-1', 'observer-1']);
  assert.deepEqual(repaired.mutations, before.mutations);
  await page.screenshot({ path: path.join(output, 'local-recovery.png') });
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
  const reopened = after.observers.filter(id => id === 'observer-2');
  assert.equal(reopened.length, 1);
  assert.equal(await page.locator('main[data-flower-selected-thread-loading="false"]').isVisible(), true);
  await waitForReply('Live after local recovery. '.repeat(6).trim());
  assert.deepEqual(after.turns, before.turns);
  assert.deepEqual(await page.evaluate(() => window.navigationFixture.sideStarts), side.starts);
  assert.deepEqual(after.mutations, before.mutations);
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'reconnected.png') });
  await session.closeElectron(application);
  await session.writeEvidence(path.join(output, 'summary-isolation.json'), { status: 'passed', platform: process.platform, streams: after.streams,
    observers: [...new Set(after.observers)], explicitSubmissions: before.turns.length, additionalMutations: after.mutations.length - before.mutations.length,
    sideStreams: side.streams, sideStarts: side.starts.length, sideReads: side.reads.length, interruptions: 0, sideDraftPreserved: true,
    liveExtents, liveBytes: sideBodies.at(-1).through_bytes, bodyRequests: sideBodies.length, failedBodyReads: 1,
    peerReadOnly: true, draftPreserved: true, failedLocalReads: 2, localRecoveryStreams: repaired.streams,
    receivedLiveReplyAfterRepair: true, editableAfterReconnect: true, reopenedDraftReads: reopened.length });
});
