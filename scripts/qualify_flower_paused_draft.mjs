import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { webkit } = createRequire(new URL('../internal/envapp/ui_src/package.json', import.meta.url))('playwright');
const { url, thread, peer, parts } = JSON.parse(readFileSync(0, 'utf8'));
const browser = await webkit.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
  context.setDefaultTimeout(10000);
  let page = await context.newPage();
  const errors = [];
  const history = [];
  let streams = 0;
  let stops = 0;
  context.on('weberror', event => errors.push([performance.now(), event.error().message]));
  context.on('response', response => {
    const route = new URL(response.url());
    if (response.status() >= 400) errors.push([response.status(), route.pathname, route.searchParams.get('op')]);
  });
  context.on('request', request => {
    const route = new URL(request.url());
    if (route.pathname === '/live') streams++;
    if (route.searchParams.get('op') === 'cancel') stops++;
    if (route.searchParams.get('op') === 'history' && route.searchParams.get('id') === thread) history.push(request.postDataJSON());
  });
  const send = async (id, text) => {
    const sent = await page.request.post(url + '/_redeven_proxy/api/ai/threads/' + id + '/turns', {
      data: { client_request_id: 'paused-' + id, input: { text } },
    });
    assert.equal(sent.status(), 202, await sent.text());
    return (await sent.json()).data.run_id;
  };
  const settled = id => page.locator('main[data-flower-selected-thread-id="' + id + '"][data-flower-selected-thread-loading="false"]');
  const select = async id => {
    await page.locator('[data-thread-id="' + id + '"] button').first().click();
    await settled(id).waitFor();
  };
  const message = text => page.locator('[data-flower-message-id]').filter({ hasText: text, visible: true });
  const open = () => page.goto(url + '/?cpu=1&live-read-state&thread=' + thread, { waitUntil: 'domcontentloaded' });
  await open();
  await settled(thread).waitFor();
  const startedAt = performance.now();
  const run = await send(thread, 'Hold the first response');
  await message(parts[0]).waitFor();
  const pausedAt = performance.now();
  await page.close();
  page = await context.newPage();
  const composer = page.locator('.flower-composer-content textarea');
  await page.waitForTimeout(16000);
  history.length = 0;
  const openedAt = performance.now();
  await open();
  await message(parts[0]).waitFor();
  const visibleMs = Math.round(performance.now() - openedAt);
  await page.getByText('Waiting for model to continue', { exact: false }).first().waitFor();
  await page.waitForTimeout(1100);
  console.log(JSON.stringify({ visibleMs, historyReads: history.length, loading: !await settled(thread).isVisible() }));
  assert.equal(await settled(thread).isVisible(), true);
  assert.equal(history.length, 1);
  assert.ok(history[0].observer_id && history[0].reading_revision > 0);
  assert.equal(streams, 2);
  const draft = 'Preserve this draft';
  await composer.fill(draft);
  await select(peer);
  const otherRun = await send(peer, 'Hold until stopped');
  await message(parts[2]).waitFor();
  await page.locator('[data-flower-primary-action="stop"]').click();
  await page.locator('main[data-flower-selected-thread-status="canceled"]').waitFor();
  await page.locator('[data-flower-primary-action="stop"]').waitFor({ state: 'hidden' });
  assert.equal(stops, 1);
  await select(thread);
  await message(parts[0]).waitFor();
  assert.equal(await composer.inputValue(), draft);
  await composer.press('End');
  await composer.pressSequentially(' after switching');
  const readsAfterSwitch = history.length;
  assert.deepEqual(errors, []);
  assert.equal(readsAfterSwitch, 2);
  await page.waitForTimeout(Math.max(0, 110000 - (performance.now() - pausedAt)));
  assert.equal(await message(parts[1]).count(), 0);
  await message(parts[0]).waitFor();
  assert.equal(history.length, readsAfterSwitch);
  assert.equal(await settled(thread).isVisible(), true);
  assert.equal(await composer.isEditable(), true);
  assert.equal(streams, 2);
  assert.deepEqual(errors, []);
  await message(parts[1]).waitFor({ timeout: 40000 });
  const elapsedMs = Math.round(performance.now() - pausedAt);
  assert.ok(performance.now() - startedAt >= 120000);
  await page.locator('main[data-flower-selected-thread-status="success"]').waitFor();
  await page.locator('[data-flower-primary-action="stop"]').waitFor({ state: 'hidden' });
  await settled(thread).waitFor();
  assert.equal(await composer.inputValue(), draft + ' after switching');
  assert.equal(await message(parts[1]).count(), 1);
  assert.equal(streams, 2);
  assert.equal(stops, 1);
  for (const [id, runID, outcome] of [[thread, run, 'completed'], [peer, otherRun, 'cancelled']]) {
    const response = await page.request.post(url + '/fixture?op=history&id=' + id, { data: { reading_tail: true } });
    assert.equal(response.status(), 200);
    const { current } = await response.json();
    assert.equal(current.run_id, runID);
    assert.equal(current.last_outcome, outcome);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ elapsedMs, streams, stops, readsAfterSwitch, draftPreserved: true, resumed: true }));
} finally {
  await browser.close();
}
